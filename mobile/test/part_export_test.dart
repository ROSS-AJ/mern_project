import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:partwise_mobile/part_export.dart';

Layout _sample() => Layout.fromJson(jsonDecode(
        File('test/fixtures/sample_layout.json').readAsStringSync())
    as Map<String, dynamic>);

double _r(double n) => (n * 1e6).round() / 1e6;

void main() {
  test('cuts each part exactly like the website (crop.ts)', () {
    // Produced by running the website's partShapes() on the same layout.
    final expected = jsonDecode(
        File('test/fixtures/sample_layout_web_shapes.json').readAsStringSync());
    final layout = _sample();
    final actual = {
      for (final part in layout.parts)
        part.id: partShapes(layout, part.id)
            .map((g) => g
                .map((s) => {
                      'page': s.page,
                      'band': s.isBand,
                      'rects': s.rects
                          .map((r) => [
                                _r(r.rect.x),
                                _r(r.rect.y),
                                _r(r.rect.w),
                                _r(r.rect.h),
                                r.deskewed,
                              ])
                          .toList(),
                    })
                .toList())
            .toList(),
    };
    expect(jsonDecode(jsonEncode(actual)), equals(expected));
  });

  test('only parts with staffs can be exported', () {
    final names = _sample().exportableParts.map((p) => p.name);
    expect(names, ['Piano', 'Violin I', 'Cello']);
  });

  test('builds a separate PDF for a part', () async {
    final layout = _sample();
    final violin = layout.parts.firstWhere((p) => p.id == 'vn');
    final pages = pagesForPart(layout, violin.id);
    expect(pages, {0, 1, 2});

    final white = img.Image(width: 306, height: 396)
      ..clear(img.ColorRgb8(255, 255, 255));
    final jpeg = Uint8List.fromList(img.encodeJpg(white));
    final sources = {for (final i in pages) i: RenderedPage(jpeg, 612, 792)};

    final bytes = await buildPartPdf(layout, violin, sources);
    expect(latin1.decode(bytes.sublist(0, 5)), '%PDF-');
    expect(latin1.decode(bytes.sublist(bytes.length - 6)).trim(), '%%EOF');
    // Each source page image is embedded once per part PDF.
    expect(bytes.length, greaterThan(jpeg.length * pages.length));
  });

  test('file names and fonts', () {
    expect(partFileName('Carol: of the Bells', 'Violin I'),
        'Carol- of the Bells - Violin I.pdf');
    expect(printable('Clarinet in B♭'), 'Clarinet in Bb');
    expect(printable('Dvořák'), 'Dvo?ák');
  });
}
