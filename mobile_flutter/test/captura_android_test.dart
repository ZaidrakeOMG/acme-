import 'package:flutter_test/flutter_test.dart';
import 'package:acma_mobile/captura_android.dart';

void main() {
  test('captura explícita de imágenes abre cámara nativa', () {
    expect(usarCamaraNativa(true, ['image/*']), isTrue);
    expect(usarCamaraNativa(true, ['.jpg, .png']), isTrue);
  });
  test('galería, documentos y tipos mixtos no abren cámara', () {
    expect(usarCamaraNativa(false, ['image/*']), isFalse);
    expect(usarCamaraNativa(true, ['application/pdf']), isFalse);
    expect(usarCamaraNativa(true, ['image/*', 'video/*']), isFalse);
    expect(usarCamaraNativa(true, []), isFalse);
  });
}
