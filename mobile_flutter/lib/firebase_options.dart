// Configuración pública inyectada al compilar. No contiene credenciales de servidor.
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';

class DefaultFirebaseOptions {
  static const _apiKey = String.fromEnvironment('FCM_API_KEY');
  static const _appId = String.fromEnvironment('FCM_APP_ID');
  static const _sender = String.fromEnvironment('FCM_SENDER_ID');
  static const _project = String.fromEnvironment('FCM_PROJECT_ID');
  static const _bucket = String.fromEnvironment('FCM_STORAGE_BUCKET');

  static bool get configurado => !kIsWeb &&
      defaultTargetPlatform == TargetPlatform.android &&
      _apiKey.isNotEmpty && _appId.isNotEmpty &&
      _sender.isNotEmpty && _project == 'acma-cc679';

  static FirebaseOptions get currentPlatform {
    if (!configurado) {
      throw UnsupportedError('Firebase no configurado para esta plataforma.');
    }
    return const FirebaseOptions(
      apiKey: _apiKey, appId: _appId, messagingSenderId: _sender,
      projectId: _project, storageBucket: _bucket,
    );
  }
}
