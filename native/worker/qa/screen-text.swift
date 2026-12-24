import AppKit
import Vision

guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath:CommandLine.arguments[1]) as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { exit(1) }
let request = VNRecognizeTextRequest()
request.recognitionLanguages = ["ko-KR","en-US"]
try VNImageRequestHandler(cgImage:image).perform([request])
let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
let text = lines.joined().replacingOccurrences(of:" ",with:"")
print(lines.joined(separator:" | "))
exit(text.contains("한눈에") && (text.contains("면세환율") || text.contains("근무시간")) ? 0 : 1)
