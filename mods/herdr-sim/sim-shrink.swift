// Re-serves a serve-sim MJPEG stream smaller, for viewers on another computer:
// full-size simulator frames (~180 KB at 1260x2736) are too heavy for Wi-Fi
// and an SSH tunnel. Same multipart shape as serve-sim, so the mod reads both.
//
// usage: sim-shrink <upstream port> <upstream path> <listen port> [long edge px] [quality 0-1] [max fps]
//
// Only the newest frame matters: one reader keeps the latest upstream frame,
// one encoder shrinks it while anyone watches, and each viewer gets the newest
// shrunk frame whenever its socket can take one. Exits a few seconds after the
// last viewer leaves, or when the upstream helper is gone.
import Foundation
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count >= 4, let upPort = UInt16(args[1]), let listenPort = UInt16(args[3]) else {
    FileHandle.standardError.write("usage: sim-shrink <upstream port> <path> <listen port> [edge] [quality] [fps]\n".data(using: .utf8)!)
    exit(2)
}
let upPath = args[2]
let edge = args.count > 4 ? Int(args[4]) ?? 1100 : 1100
let quality = args.count > 5 ? Double(args[5]) ?? 0.6 : 0.6
let minGap = 1.0 / (args.count > 6 ? Double(args[6]) ?? 24 : 24)
let idleExit: TimeInterval = 20

signal(SIGPIPE, SIG_IGN)

final class Shared {
    let lock = NSCondition()
    var raw: Data? = nil, rawSeq = 0
    var out: Data? = nil, outSeq = 0
    var viewers = 0
    var lastViewer = Date()
}
let state = Shared()

func connectLocal(_ port: UInt16) -> Int32? {
    let fd = socket(AF_INET, SOCK_STREAM, 0)
    if fd < 0 { return nil }
    var addr = sockaddr_in()
    addr.sin_family = sa_family_t(AF_INET)
    addr.sin_port = port.bigEndian
    addr.sin_addr.s_addr = inet_addr("127.0.0.1")
    let ok = withUnsafePointer(to: &addr) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
    if ok != 0 { close(fd); return nil }
    return fd
}

func writeAll(_ fd: Int32, _ data: Data) -> Bool {
    data.withUnsafeBytes { (p: UnsafeRawBufferPointer) -> Bool in
        var off = 0
        while off < p.count {
            let n = write(fd, p.baseAddress! + off, p.count - off)
            if n <= 0 { return false }
            off += n
        }
        return true
    }
}

// Reads upstream frames; returns when the stream ends.
func readUpstream(_ fd: Int32) {
    _ = writeAll(fd, "GET \(upPath) HTTP/1.1\r\nHost: 127.0.0.1:\(upPort)\r\n\r\n".data(using: .utf8)!)
    var buf = Data()
    var chunk = [UInt8](repeating: 0, count: 1 << 16)
    let sep = Data("\r\n\r\n".utf8)
    var skippedHttpHead = false
    while true {
        let n = read(fd, &chunk, chunk.count)
        if n <= 0 { return }
        buf.append(chunk, count: n)
        while true {
            guard let h = buf.range(of: sep) else { break }
            let head = String(decoding: buf[buf.startIndex..<h.lowerBound], as: UTF8.self)
            if !skippedHttpHead && head.hasPrefix("HTTP/") {
                skippedHttpHead = true
                buf.removeSubrange(buf.startIndex..<h.upperBound)
                continue
            }
            guard let m = head.range(of: "Content-Length: ", options: .caseInsensitive) else {
                buf.removeSubrange(buf.startIndex..<h.upperBound)
                continue
            }
            let len = Int(head[m.upperBound...].prefix(while: { $0.isNumber })) ?? 0
            let start = h.upperBound
            guard buf.endIndex - start >= len else { break }
            let frame = buf.subdata(in: start..<(start + len))
            buf.removeSubrange(buf.startIndex..<(start + len))
            state.lock.lock()
            state.raw = frame
            state.rawSeq += 1
            state.lock.broadcast()
            state.lock.unlock()
        }
    }
}

func shrink(_ jpeg: Data) -> Data? {
    guard let src = CGImageSourceCreateWithData(jpeg as CFData, nil) else { return nil }
    let opts: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceThumbnailMaxPixelSize: edge,
        kCGImageSourceCreateThumbnailWithTransform: true,
    ]
    guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
    let out = NSMutableData()
    guard let dst = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    return CGImageDestinationFinalize(dst) ? out as Data : nil
}

// Upstream: reconnect while the helper restarts; give up when it's gone.
Thread.detachNewThread {
    var lastOk = Date()
    while true {
        if let fd = connectLocal(upPort) {
            lastOk = Date()
            readUpstream(fd)
            close(fd)
        }
        if Date().timeIntervalSince(lastOk) > 5 { exit(0) }
        Thread.sleep(forTimeInterval: 0.3)
    }
}

// Encoder: the newest raw frame, at most maxFps, only while someone watches.
Thread.detachNewThread {
    var done = 0
    var last = Date.distantPast
    while true {
        state.lock.lock()
        while state.rawSeq == done || state.viewers == 0 { state.lock.wait() }
        let raw = state.raw!
        done = state.rawSeq
        state.lock.unlock()
        let wait = minGap - Date().timeIntervalSince(last)
        if wait > 0 { Thread.sleep(forTimeInterval: wait) }
        last = Date()
        guard let small = autoreleasepool(invoking: { shrink(raw) }) else { continue }
        state.lock.lock()
        state.out = small
        state.outSeq += 1
        state.lock.broadcast()
        state.lock.unlock()
    }
}

// Idle watchdog.
Thread.detachNewThread {
    while true {
        Thread.sleep(forTimeInterval: 1)
        state.lock.lock()
        let idle = state.viewers == 0 && Date().timeIntervalSince(state.lastViewer) > idleExit
        state.lock.unlock()
        if idle { exit(0) }
    }
}

func serve(_ fd: Int32) {
    var req = [UInt8](repeating: 0, count: 4096)
    _ = read(fd, &req, req.count)
    let head = "HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=frame\r\nCache-Control: no-cache, no-store\r\nConnection: keep-alive\r\n\r\n"
    state.lock.lock()
    state.viewers += 1
    state.lock.broadcast()
    state.lock.unlock()
    defer {
        state.lock.lock()
        state.viewers -= 1
        state.lastViewer = Date()
        state.lock.unlock()
        close(fd)
    }
    guard writeAll(fd, Data(head.utf8)) else { return }
    var sent = 0
    while true {
        state.lock.lock()
        while state.outSeq == sent { state.lock.wait() }
        let frame = state.out!
        sent = state.outSeq
        state.lock.unlock()
        var part = Data("--frame\r\nContent-Type: image/jpeg\r\nContent-Length: \(frame.count)\r\n\r\n".utf8)
        part.append(frame)
        part.append(Data("\r\n".utf8))
        if !writeAll(fd, part) { return }
    }
}

let server = socket(AF_INET, SOCK_STREAM, 0)
var yes: Int32 = 1
setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
var addr = sockaddr_in()
addr.sin_family = sa_family_t(AF_INET)
addr.sin_port = listenPort.bigEndian
addr.sin_addr.s_addr = inet_addr("127.0.0.1")
let bound = withUnsafePointer(to: &addr) {
    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(server, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
}
guard bound == 0, listen(server, 8) == 0 else {
    FileHandle.standardError.write("sim-shrink: can't listen on 127.0.0.1:\(listenPort)\n".data(using: .utf8)!)
    exit(1)
}
while true {
    let fd = accept(server, nil, nil)
    if fd < 0 { continue }
    var one: Int32 = 1
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, socklen_t(MemoryLayout<Int32>.size))
    Thread.detachNewThread { serve(fd) }
}
