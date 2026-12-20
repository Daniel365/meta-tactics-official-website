import Foundation
import PDFKit

let args = CommandLine.arguments
guard args.count >= 3 else { print("usage: extract_pdf <in.pdf> <out.txt>"); exit(1) }
let doc = PDFDocument(url: URL(fileURLWithPath: args[1]))!
var out = ""
for i in 0..<doc.pageCount {
    if let page = doc.page(at: i) {
        out += "\n\n===== PAGE \(i+1) =====\n"
        out += page.string ?? "[NO TEXT]"
    }
}
try! out.write(toFile: args[2], atomically: true, encoding: .utf8)
print("pages=\(doc.pageCount) chars=\(out.count)")
