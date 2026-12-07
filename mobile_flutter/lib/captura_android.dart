/// Solo los inputs de captura explícita de imágenes deben abrir la cámara.
bool usarCamaraNativa(bool captura, List<String> tipos) {
  if (!captura) return false;
  final aceptados = tipos.expand((tipo) => tipo.split(','))
      .map((tipo) => tipo.trim().toLowerCase()).where((tipo) => tipo.isNotEmpty);
  return aceptados.isNotEmpty && aceptados.every((tipo) =>
      tipo.startsWith('image/') || const {'.jpg', '.jpeg', '.png', '.webp', '.heic'}.contains(tipo));
}
