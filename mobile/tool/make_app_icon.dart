// Makes assets/app-icon.png from the logo: a full square (no transparent
// corners, which iOS doesn't allow) at 1024 px. The phone rounds the corners.
// Run: dart run tool/make_app_icon.dart
import 'dart:io';
import 'package:image/image.dart' as img;

void main() {
  final logo = img.decodePng(File('assets/partwise-logo.png').readAsBytesSync())!;
  final bg = logo.getPixel(logo.width ~/ 10, logo.height ~/ 2); // logo background
  final square = img.Image(width: logo.width, height: logo.height)
    ..clear(img.ColorRgb8(bg.r.toInt(), bg.g.toInt(), bg.b.toInt()));
  img.compositeImage(square, logo);
  final icon = img.copyResize(img.Image.from(square).convert(numChannels: 3),
      width: 1024, height: 1024, interpolation: img.Interpolation.cubic);
  File('assets/app-icon.png').writeAsBytesSync(img.encodePng(icon));
  stdout.writeln('background #${[bg.r, bg.g, bg.b].map((v) => v.toInt().toRadixString(16).padLeft(2, '0')).join()}');
}
