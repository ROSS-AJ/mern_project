// Part PDFs on the phone: a port of the website's engine/crop.ts (what gets
// cut out for each part) and pdf/exportParts.ts (how the pieces are laid out
// on Letter pages), so a part exported here matches one from the website.
//
// One difference: the website embeds the original PDF page as vectors. No
// open-source Flutter package can do that, so each source page is rendered
// once at print resolution and that image is drawn through the same clips.

import 'dart:math' as math;
import 'dart:typed_data';

import 'package:pdf/pdf.dart' as out;
import 'package:pdfx/pdfx.dart' as src;

// ---- The editor's layout (pageLayout from GET /api/projects/:id) ----------

class LRect {
  final double x, y, w, h;
  const LRect(this.x, this.y, this.w, this.h);

  factory LRect.fromJson(Map<String, dynamic> j) =>
      LRect(_d(j['x']), _d(j['y']), _d(j['w']), _d(j['h']));
}

class LStaff {
  final String id;
  final double top, bottom, spacing;
  final String? partId;
  final double? splitAbove;
  const LStaff(this.id, this.top, this.bottom, this.spacing, this.partId,
      this.splitAbove);
}

class LSystem {
  final String id;
  final List<LStaff> staffs;
  final double? bandTop, bandBottom;
  const LSystem(this.id, this.staffs, this.bandTop, this.bandBottom);

  double get top => staffs.first.top;
  double get bottom => staffs.last.bottom;
}

class LPage {
  final double width, height, angle;
  final List<LSystem> systems;
  const LPage(this.width, this.height, this.angle, this.systems);
}

class LRegion {
  final int page;
  final bool isStaff; // 'staff' text, otherwise 'shared'
  final List<LRect> rects;
  final List<String>? targets; // null = every part
  final String? partId;
  final bool suggested;
  const LRegion(this.page, this.isStaff, this.rects, this.targets, this.partId,
      this.suggested);
}

class LPart {
  final String id;
  final String name;
  const LPart(this.id, this.name);
}

class Layout {
  final String title;
  final List<LPart> parts;
  final List<LPage> pages;
  final List<LRegion> regions;
  const Layout(this.title, this.parts, this.pages, this.regions);

  factory Layout.fromJson(Map<String, dynamic> j) {
    List<Map<String, dynamic>> list(Object? v) =>
        ((v as List?) ?? const []).whereType<Map<String, dynamic>>().toList();

    final pages = list(j['pages']).map((p) {
      final systems = list(p['systems'])
          .map((s) => LSystem(
                '${s['id']}',
                list(s['staffs'])
                    .map((t) => LStaff(
                          '${t['id']}',
                          _d(t['top']),
                          _d(t['bottom']),
                          _d(t['spacing']),
                          t['partId'] as String?,
                          (t['splitAbove'] as num?)?.toDouble(),
                        ))
                    .toList(),
                (s['bandTop'] as num?)?.toDouble(),
                (s['bandBottom'] as num?)?.toDouble(),
              ))
          .where((s) => s.staffs.isNotEmpty)
          .toList();
      return LPage(_d(p['width']), _d(p['height']), _d(p['angle']), systems);
    }).toList();

    final regions = list(j['regions']).map((r) {
      // Older saves stored one box (x, y, w, h) and were always shared text.
      final rects = r['rects'] is List
          ? list(r['rects']).map(LRect.fromJson).toList()
          : [LRect.fromJson(r)];
      final targets = r['targets'];
      return LRegion(
        (r['page'] as num?)?.toInt() ?? 0,
        r['rects'] is List && r['kind'] == 'staff',
        rects,
        targets is List ? targets.map((e) => '$e').toList() : null,
        r['partId'] as String?,
        r['suggested'] == true,
      );
    }).toList();

    return Layout(
      (j['title'] as String?) ?? '',
      list(j['parts'])
          .map((p) => LPart('${p['id']}', (p['name'] as String?) ?? ''))
          .toList(),
      pages,
      regions,
    );
  }

  /// Parts that have at least one staff assigned, i.e. something to export.
  List<LPart> get exportableParts {
    final used = {
      for (final page in pages)
        for (final system in page.systems)
          for (final staff in system.staffs)
            if (staff.partId != null) staff.partId!,
    };
    return parts.where((p) => used.contains(p.id)).toList();
  }
}

double _d(Object? v) => (v as num?)?.toDouble() ?? 0;

// ---- Geometry (engine/geometry.ts) ----------------------------------------

const _epsilon = 1e-9;

LRect _bounds(List<LRect> rects) {
  final left = rects.map((r) => r.x).reduce(math.min);
  final top = rects.map((r) => r.y).reduce(math.min);
  final right = rects.map((r) => r.x + r.w).reduce(math.max);
  final bottom = rects.map((r) => r.y + r.h).reduce(math.max);
  return LRect(left, top, right - left, bottom - top);
}

double _overlap1d(double a0, double a1, double b0, double b1) =>
    math.max(0, math.min(a1, b1) - math.max(a0, b0));

List<LRect> _subtract(LRect a, LRect cut) {
  final left = math.max(a.x, cut.x);
  final right = math.min(a.x + a.w, cut.x + cut.w);
  final top = math.max(a.y, cut.y);
  final bottom = math.min(a.y + a.h, cut.y + cut.h);
  if (right - left <= _epsilon || bottom - top <= _epsilon) return [a];
  return [
    if (top > a.y) LRect(a.x, a.y, a.w, top - a.y),
    if (bottom < a.y + a.h) LRect(a.x, bottom, a.w, a.y + a.h - bottom),
    if (left > a.x) LRect(a.x, top, left - a.x, bottom - top),
    if (right < a.x + a.w) LRect(right, top, a.x + a.w - right, bottom - top),
  ].where((p) => p.w > _epsilon && p.h > _epsilon).toList();
}

List<LRect> _subtractAll(List<LRect> rects, List<LRect> cuts) {
  var result = rects;
  for (final cut in cuts) {
    result = result.expand((r) => _subtract(r, cut)).toList();
  }
  return result;
}

// ---- What gets cut out for each part (engine/crop.ts) ---------------------

/// How far a band may reach above/below its system, in staff-spaces.
const _maxReach = 6;

class _Band {
  final String? partId;
  final int firstStaff;
  int staffCount = 1;
  final double top;
  double bottom;
  _Band(this.partId, this.firstStaff, this.top, this.bottom);
}

List<_Band> _systemBands(LPage page, int index) {
  final system = page.systems[index];
  final previous = index > 0 ? page.systems[index - 1] : null;
  final next = index + 1 < page.systems.length ? page.systems[index + 1] : null;

  var above = math.max(system.top - system.staffs.first.spacing * _maxReach,
      previous != null ? (previous.bottom + system.top) / 2 : 0.0);
  if (system.bandTop != null) above = system.bandTop!;
  var below = math.min(system.bottom + system.staffs.last.spacing * _maxReach,
      next != null ? (system.bottom + next.top) / 2 : 1.0);
  if (system.bandBottom != null) below = system.bandBottom!;
  above = above.clamp(0.0, 1.0);
  below = below.clamp(0.0, 1.0);

  final between = <double>[
    for (var i = 0; i < system.staffs.length - 1; i++)
      system.staffs[i + 1].splitAbove ??
          (system.staffs[i].bottom + system.staffs[i + 1].top) / 2,
  ];

  final bands = <_Band>[];
  for (var i = 0; i < system.staffs.length; i++) {
    final staff = system.staffs[i];
    final top = i == 0 ? above : between[i - 1];
    final bottom = i == system.staffs.length - 1 ? below : between[i];
    final last = bands.isEmpty ? null : bands.last;
    if (last != null && staff.partId != null && last.partId == staff.partId) {
      last.staffCount++;
      last.bottom = bottom;
    } else {
      bands.add(_Band(staff.partId, i, top, bottom));
    }
  }
  return bands;
}

/// Which system each region belongs to (by system id), top to bottom.
Map<String, List<LRegion>> _attachRegions(Layout doc) {
  final attached = <String, List<LRegion>>{};
  final all = [
    for (var p = 0; p < doc.pages.length; p++)
      for (final s in doc.pages[p].systems) (page: p, system: s),
  ];

  for (final region in doc.regions) {
    if (region.page < 0 || region.page >= doc.pages.length) continue;
    if (region.rects.isEmpty) continue;
    final page = doc.pages[region.page];
    final box = _bounds(region.rects);
    LSystem? target;

    if (region.isStaff && region.partId != null) {
      double best = 0;
      for (var i = 0; i < page.systems.length; i++) {
        for (final band in _systemBands(page, i)) {
          if (band.partId != region.partId) continue;
          final amount = _overlap1d(band.top, band.bottom, box.y, box.y + box.h);
          if (amount > best) {
            best = amount;
            target = page.systems[i];
          }
        }
      }
    }

    if (target == null) {
      final center = box.y + box.h / 2;
      for (final s in page.systems) {
        if (s.bottom >= center) {
          target = s;
          break;
        }
      }
      target ??= page.systems.isEmpty ? null : page.systems.last;
    }
    if (target == null) {
      for (final e in all) {
        if (e.page > region.page) {
          target = e.system;
          break;
        }
      }
    }
    if (target != null) (attached[target.id] ??= []).add(region);
  }

  for (final list in attached.values) {
    list.sort((a, b) => _bounds(a.rects).y.compareTo(_bounds(b.rects).y));
  }
  return attached;
}

/// A rectangle plus its space: bands are deskewed, regions are original.
class ShapeRect {
  final LRect rect;
  final bool deskewed;
  const ShapeRect(this.rect, this.deskewed);
}

/// One piece of a part: the page drawn once through this shape.
class Shape {
  final int page;
  final bool isBand;
  final List<ShapeRect> rects;
  const Shape(this.page, this.isBand, this.rects);
}

class _WorkingBand {
  double top, bottom;
  final double maxTop, minBottom;
  final List<LRect> extra = [];
  final List<LRect> cuts = [];
  _WorkingBand(this.top, this.bottom, this.maxTop, this.minBottom);
}

/// One group of shapes per system the part plays in (see crop.ts partShapes).
List<List<Shape>> partShapes(Layout doc, String partId) {
  final attached = _attachRegions(doc);
  final groups = <List<Shape>>[];

  for (var pageIndex = 0; pageIndex < doc.pages.length; pageIndex++) {
    final page = doc.pages[pageIndex];
    for (var systemIndex = 0; systemIndex < page.systems.length; systemIndex++) {
      final system = page.systems[systemIndex];
      final mine = _systemBands(page, systemIndex)
          .where((b) => b.partId == partId)
          .map((b) {
        final first = system.staffs[b.firstStaff];
        final last = system.staffs[b.firstStaff + b.staffCount - 1];
        return _WorkingBand(b.top, b.bottom, first.top - first.spacing,
            last.bottom + last.spacing);
      }).toList();
      if (mine.isEmpty) continue;

      final copies = <Shape>[];
      for (final region in attached[system.id] ?? const <LRegion>[]) {
        if (region.suggested || region.rects.isEmpty) continue;
        final box = _bounds(region.rects);
        final samePage = region.page == pageIndex;

        if (region.isStaff) {
          if (!samePage) continue;
          if (region.partId == partId) {
            double ov(_WorkingBand b) =>
                _overlap1d(b.top, b.bottom, box.y, box.y + box.h);
            final band = mine.reduce((best, b) => ov(b) > ov(best) ? b : best);
            band.extra.addAll(region.rects);
          } else {
            for (final band in mine) {
              band.cuts.addAll(region.rects.where(
                  (r) => _overlap1d(r.y, r.y + r.h, band.top, band.bottom) > 0));
            }
          }
          continue;
        }

        if (region.targets != null && !region.targets!.contains(partId)) {
          continue;
        }
        final center = box.y + box.h / 2;
        _WorkingBand? home;
        if (samePage) {
          for (final b in mine) {
            if (center >= b.top && center <= b.bottom) {
              home = b;
              break;
            }
          }
        }
        if (home != null) {
          home.extra.addAll(region.rects);
          continue;
        }

        copies.add(Shape(region.page, false,
            region.rects.map((r) => ShapeRect(r, false)).toList()));
        if (!samePage) continue;
        final boxBottom = box.y + box.h;
        for (final band in mine) {
          if (box.y < band.top && boxBottom > band.top) {
            band.top = math.min(boxBottom, band.maxTop);
          } else if (box.y < band.bottom && boxBottom > band.bottom) {
            band.bottom = math.max(box.y, band.minBottom);
          }
        }
      }

      groups.add([
        ...copies,
        ...mine.map((band) => Shape(pageIndex, true, [
              ..._subtractAll(
                      [LRect(0, band.top, 1, band.bottom - band.top)], band.cuts)
                  .map((r) => ShapeRect(r, true)),
              ...band.extra.map((r) => ShapeRect(r, false)),
            ])),
      ]);
    }
  }
  return groups;
}

// ---- Laying out a part PDF (pdf/exportParts.ts) ----------------------------

const _pageWidth = 612.0; // US Letter, points
const _pageHeight = 792.0;
const _margin = 36.0;
const _systemGap = 14.0;
const _pieceGap = 2.0;

/// A source page rendered to an image, and its size in PDF points.
class RenderedPage {
  final Uint8List jpeg;
  final double width, height;
  const RenderedPage(this.jpeg, this.width, this.height);
}

/// A box in source-page points, measured from the top-left corner.
class _Box {
  final double left, top, right, bottom;
  const _Box(this.left, this.top, this.right, this.bottom);
  double get w => right - left;
  double get h => bottom - top;
}

/// Page-fraction rectangle -> box in page points. Band rectangles are in
/// deskewed space, so their corners are first rotated back by the deskew angle.
_Box _toBox(ShapeRect shapeRect, LPage page, RenderedPage source) {
  final r = shapeRect.rect;
  final angle = shapeRect.deskewed ? -page.angle * math.pi / 180 : 0.0;
  final c = math.cos(angle), s = math.sin(angle);
  final w = page.width > 0 ? page.width : source.width;
  final h = page.height > 0 ? page.height : source.height;
  final xs = <double>[], ys = <double>[];
  for (final (fx, fy) in [
    (r.x, r.y),
    (r.x + r.w, r.y),
    (r.x, r.y + r.h),
    (r.x + r.w, r.y + r.h),
  ]) {
    final dx = fx * w - w / 2, dy = fy * h - h / 2;
    xs.add((dx * c - dy * s + w / 2) / w * source.width);
    ys.add((dx * s + dy * c + h / 2) / h * source.height);
  }
  return _Box(xs.reduce(math.min), ys.reduce(math.min), xs.reduce(math.max),
      ys.reduce(math.max));
}

_Box _union(List<_Box> boxes) => _Box(
      boxes.map((b) => b.left).reduce(math.min),
      boxes.map((b) => b.top).reduce(math.min),
      boxes.map((b) => b.right).reduce(math.max),
      boxes.map((b) => b.bottom).reduce(math.max),
    );

/// The standard PDF fonts only cover Latin-1; swap or drop anything else.
String printable(String text) {
  final buffer = StringBuffer();
  for (final rune in text.runes) {
    if (rune <= 0xff) {
      buffer.writeCharCode(rune);
    } else if (rune == 0x266d) {
      buffer.write('b'); // ♭
    } else if (rune == 0x266f) {
      buffer.write('#'); // ♯
    } else if (rune == 0x266e) {
      // ♮: leave it out
    } else if (rune == 0x2013 || rune == 0x2014) {
      buffer.write('-');
    } else if (rune == 0x2018 || rune == 0x2019) {
      buffer.write("'");
    } else if (rune == 0x201c || rune == 0x201d) {
      buffer.write('"');
    } else {
      buffer.write('?');
    }
  }
  return buffer.toString();
}

class _Placed {
  final Shape shape;
  final List<_Box> boxes;
  final _Box outer;
  _Placed(this.shape, this.boxes, this.outer);
}

class _Group {
  final List<_Placed> shapes;
  final double height;
  _Group(this.shapes, this.height);
}

class _PartWriter {
  _PartWriter(this.doc, this.partName, this.title)
      : font = out.PdfFont.helvetica(doc),
        bold = out.PdfFont.helveticaBold(doc);

  final out.PdfDocument doc;
  final out.PdfFont font, bold;
  final String partName, title;
  out.PdfGraphics? _g;
  double _cursor = 0;
  int _pageNumber = 0;

  static const _ink = out.PdfColor(0.08, 0.1, 0.12);
  static const _grey = out.PdfColor(0.4, 0.42, 0.45);

  void newPage() {
    final page = out.PdfPage(doc,
        pageFormat: const out.PdfPageFormat(_pageWidth, _pageHeight));
    final g = page.getGraphics();
    _g = g;
    _pageNumber++;
    var top = _pageHeight - _margin;
    if (_pageNumber == 1) {
      g.setFillColor(_ink);
      g.drawString(bold, 16, partName, _margin, top - 16);
      if (title.isNotEmpty) {
        g.setFillColor(_grey);
        g.drawString(font, 9, title, _margin, top - 30);
      }
      top -= 42;
    } else {
      final header =
          title.isNotEmpty ? '$partName · $title' : partName;
      g.setFillColor(_grey);
      g.drawString(font, 8, header, _margin, top - 9);
      final number = '$_pageNumber';
      g.drawString(font, 8, number,
          _pageWidth - _margin - font.stringMetrics(number).width * 8, top - 9);
      top -= 18;
    }
    _cursor = top;
  }

  void place(_Group group, double scale, out.PdfImage Function(int) imageFor,
      Map<int, RenderedPage> sources) {
    const available = _pageHeight - _margin * 2 - 42;
    // A system taller than a whole page is shrunk to fit.
    final s =
        group.height * scale > available ? available / group.height : scale;
    if (_g == null || _cursor - group.height * s < _margin) newPage();
    final g = _g!;

    for (final placed in group.shapes) {
      final outer = placed.outer;
      final source = sources[placed.shape.page]!;
      // Where the shape's outer box lands (PDF space: y grows upward).
      final x = _margin + outer.left * s;
      final y = _cursor - outer.h * s;

      g.saveContext();
      for (final box in placed.boxes) {
        g.drawRect(x + (box.left - outer.left) * s,
            y + (outer.bottom - box.bottom) * s, box.w * s, box.h * s);
      }
      g.clipPath();
      g.drawImage(imageFor(placed.shape.page), x - outer.left * s,
          y - (source.height - outer.bottom) * s, source.width * s,
          source.height * s);
      g.restoreContext();
      _cursor = y - _pieceGap;
    }
    _cursor -= _systemGap - _pieceGap;
  }
}

/// The source pages a part needs (so only those get rendered).
Set<int> pagesForPart(Layout layout, String partId) => {
      for (final group in partShapes(layout, partId))
        for (final shape in group)
          if (shape.rects.isNotEmpty) shape.page,
    };

/// One part as its own PDF, laid out like the website's part export.
Future<Uint8List> buildPartPdf(
    Layout layout, LPart part, Map<int, RenderedPage> sources) async {
  final doc = out.PdfDocument();
  final images = <int, out.PdfImage>{};
  out.PdfImage imageFor(int index) =>
      images[index] ??= out.PdfImage.jpeg(doc, image: sources[index]!.jpeg);

  final groups = <_Group>[];
  for (final group in partShapes(layout, part.id)) {
    final shapes = <_Placed>[];
    double height = 0;
    for (final shape in group) {
      final source = sources[shape.page];
      if (shape.rects.isEmpty || source == null) continue;
      final boxes = shape.rects
          .map((r) => _toBox(r, layout.pages[shape.page], source))
          .toList();
      final outer = _union(boxes);
      shapes.add(_Placed(shape, boxes, outer));
      height += outer.h + _pieceGap;
    }
    if (shapes.isNotEmpty) groups.add(_Group(shapes, height));
  }

  // One scale for the whole part so every system is the same size.
  final widest = [
    1.0,
    for (final g in groups)
      for (final p in g.shapes)
        if (p.shape.isBand) p.outer.w,
  ].reduce(math.max);
  final scale = math.min(1.0, (_pageWidth - _margin * 2) / widest);

  final writer = _PartWriter(
      doc,
      printable(part.name.isEmpty ? 'Untitled part' : part.name),
      printable(layout.title));
  if (groups.isEmpty) {
    writer.newPage();
  } else {
    for (final group in groups) {
      writer.place(group, scale, imageFor, sources);
    }
  }
  return doc.save();
}

/// Renders the given pages of the original PDF for part export.
/// [scale] 3 is 216 dpi before the part is shrunk to fit Letter width.
Future<Map<int, RenderedPage>> renderPages(Uint8List pdfBytes, Set<int> pages,
    {double scale = 3}) async {
  final document = await src.PdfDocument.openData(pdfBytes);
  final result = <int, RenderedPage>{};
  try {
    for (final index in pages.toList()..sort()) {
      if (index < 0 || index >= document.pagesCount) continue;
      final page = await document.getPage(index + 1);
      try {
        final image = await page.render(
          width: page.width * scale,
          height: page.height * scale,
          format: src.PdfPageImageFormat.jpeg,
          backgroundColor: '#FFFFFF',
          quality: 90,
          forPrint: true,
        );
        if (image == null) {
          throw StateError('Could not render page ${index + 1}');
        }
        result[index] = RenderedPage(image.bytes, page.width, page.height);
      } finally {
        await page.close();
      }
    }
  } finally {
    await document.close();
  }
  return result;
}

/// "Title - Part.pdf", like the website.
String partFileName(String title, String partName) {
  String safe(String s) {
    final cleaned = s.replaceAll(RegExp(r'[\\/:*?"<>|]+'), '-').trim();
    return cleaned.isEmpty ? 'part' : cleaned;
  }

  return '${safe(title)} - ${safe(partName)}.pdf';
}
