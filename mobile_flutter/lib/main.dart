// ignore_for_file: deprecated_member_use
import 'dart:async';
import 'dart:io';
import 'dart:convert';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import 'configuracion_acma.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(
    statusBarColor: Color(0xFF24242C),
    statusBarIconBrightness: Brightness.light,
    systemNavigationBarColor: Color(0xFFF9F7FA),
    systemNavigationBarIconBrightness: Brightness.dark,
  ));
  runApp(const AplicacionAcma());
}

class AplicacionAcma extends StatelessWidget {
  const AplicacionAcma({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'ACMA',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(
            seedColor: const Color(0xFF9F2444),
            surface: const Color(0xFFF9F7FA),
          ),
          useMaterial3: true,
          scaffoldBackgroundColor: const Color(0xFFF9F7FA),
          textTheme: const TextTheme(
            headlineSmall: TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF28262D)),
            titleLarge: TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF28262D)),
            bodyMedium: TextStyle(color: Color(0xFF4E6179), height: 1.45),
          ),
          filledButtonTheme: FilledButtonThemeData(
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFF9F2444),
              foregroundColor: Colors.white,
              minimumSize: const Size(160, 48),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
          ),
        ),
        home: const VistaAcma(),
      );
}

/// Capa móvil de transición: React se dibuja sin recrearlo ni perder sus estilos.
/// No es todavía una migración nativa pantalla por pantalla.
class VistaAcma extends StatefulWidget {
  const VistaAcma({super.key});

  @override
  State<VistaAcma> createState() => _VistaAcmaState();
}

class _VistaAcmaState extends State<VistaAcma> with WidgetsBindingObserver {
  Uri? _origen = ConfiguracionAcma.url;
  Future<bool>? _firebase;
  bool _registrandoPush = false;
  StreamSubscription<String>? _tokenSub;
  StreamSubscription<RemoteMessage>? _mensajeSub, _abrirSub;
  String? _folioPendiente;

  Future<bool> _iniciarFirebase() async {
    if (!Platform.isAndroid) return false;
    try {
      const apiKey = String.fromEnvironment('FCM_API_KEY');
      const appId = String.fromEnvironment('FCM_APP_ID');
      const sender = String.fromEnvironment('FCM_SENDER_ID');
      const project = String.fromEnvironment('FCM_PROJECT_ID');
      if ([apiKey, appId, sender, project].any((v) => v.isEmpty)) return false;
      await Firebase.initializeApp(options: const FirebaseOptions(apiKey: apiKey, appId: appId, messagingSenderId: sender, projectId: project));
      _tokenSub = FirebaseMessaging.instance.onTokenRefresh.listen((_) => unawaited(_registrarPush()));
      _mensajeSub = FirebaseMessaging.onMessage.listen((m) {
        if (!mounted) return;
        final n = m.notification;
        if (n == null) return;
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(n.title ?? 'Aviso ACMA'), action: SnackBarAction(label: 'Abrir', onPressed: () => _abrirPush(m))));
      });
      _abrirSub = FirebaseMessaging.onMessageOpenedApp.listen(_abrirPush);
      final inicial = await FirebaseMessaging.instance.getInitialMessage();
      if (inicial != null) _abrirPush(inicial);
      return true;
    } catch (_) { return false; }
  }

  void _abrirPush(RemoteMessage m) {
    final id = m.data['folio_id'];
    if (id is! String || !RegExp(r'^[0-9a-fA-F-]{36}
  WebViewController? _controlador;
  int _progreso = 0;
  bool _fallo = false;
  String _detalle = 'No se pudo conectar con ACMA';
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    final destino = _origen;
    if (destino != null) {
      try {
        _abrirServidor(destino);
      } catch (_) {
        // Un plugin WebView no registrado (p. ej. test sin plataforma)
        // no debe exponer ni permitir cambiar el servidor de ACMA.
        _detalle = 'No fue posible iniciar la vista web de ACMA.';
      }
    }
  }

  /// Estado Android verificado por el sistema, no por el navegador WebView.
  /// Permite recuperar el login si una versión anterior no expuso el canal JS.
  Future<void> _publicarNotificacionesEnWeb() async {
    final controlador = _controlador;
    final base = _origen;
    if (controlador == null || base == null || !Platform.isAndroid) return;
    try {
      final uri = Uri.tryParse(await controlador.currentUrl() ?? '');
      if (uri == null || !ConfiguracionAcma.mismoOrigen(base, uri)) return;
      final estado = await Permission.notification.status;
      await controlador.runJavaScript(
        'window.__acmaNotificacionesAutorizadas = ${estado.isGranted};'
        'window.__acmaGpsNativoDisponible = true;'
        'window.__acmaAppVersion = "0.1.8";',
      );
    } catch (_) {
      // La pantalla continúa operativa: el canal nativo es la primera opción.
    }
  }


  void _abrirServidor(Uri origen) {
    if (!mounted) return;
    final controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xFFF9F7FA))
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: (valor) {
            // Evitar reconstruir toda la WebView por cada 1% de carga.
            if (mounted && (valor == 100 || valor >= _progreso + 15)) {
              setState(() => _progreso = valor);
            }
          },
          onPageStarted: (_) {
            if (mounted) setState(() { _fallo = false; _progreso = 0; });
          },
          onPageFinished: (_) {
            if (mounted && _progreso != 100) setState(() => _progreso = 100);
            unawaited(_publicarNotificacionesEnWeb());
          },
          onWebResourceError: (error) {
            if (error.isForMainFrame == true && mounted) {
              setState(() {
                _fallo = true;
                _detalle = error.description;
              });
            }
          },
          onNavigationRequest: _navegar,
        ),
      );
    // JavaScriptChannel para el permiso NATIVO de notificaciones Android.
    // El navegador WebView normalmente no expone Notification.requestPermission.
    // Nunca responder a sitios o marcos ajenos al dominio HTTPS de ACMA.
    final puentePush = controller.addJavaScriptChannel('AcmaPush', onMessageReceived: (mensaje) {
      unawaited(() async {
        final actual = Uri.tryParse(await controller.currentUrl() ?? '');
        if (actual != null && ConfiguracionAcma.mismoOrigen(origen, actual) && mensaje.message == 'registrar') await _registrarPush();
      }());
    });
    final puentePermisos = controller.addJavaScriptChannel(
      'AcmaPermisos',
      onMessageReceived: (mensaje) {
        unawaited(() async {
          final actual = Uri.tryParse(await controller.currentUrl() ?? '');
          if (actual == null ||
              !ConfiguracionAcma.mismoOrigen(origen, actual)) {
            return;
          }
          if (mensaje.message == 'abrir_ajustes') {
            await openAppSettings();
            return;
          }
          if (mensaje.message == 'consultar_ubicacion' ||
              mensaje.message == 'solicitar_ubicacion') {
            bool autorizado = false;
            bool servicioActivo = false;
            try {
              var permiso = await Permission.locationWhenInUse.status;
              if (mensaje.message == 'solicitar_ubicacion' && !permiso.isGranted) {
                permiso = await Permission.locationWhenInUse.request();
              }
              autorizado = permiso.isGranted;
              servicioActivo = (await Permission.locationWhenInUse.serviceStatus).isEnabled;
            } catch (_) { /* No se simula autorización. */ }
            try {
              final actual = Uri.tryParse(await controller.currentUrl() ?? '');
              if (actual == null || !ConfiguracionAcma.mismoOrigen(origen, actual)) return;
              await controller.runJavaScript(
                "window.dispatchEvent(new CustomEvent('acma:estado-gps', "
                "{detail:{autorizado:$autorizado,servicioActivo:$servicioActivo}}));",
              );
            } catch (_) { /* El usuario pudo cambiar de pantalla. */ }
            return;
          }
          final consultar = mensaje.message == 'consultar_notificaciones';
          if (!consultar && mensaje.message != 'solicitar_notificaciones') {
            return;
          }
          bool autorizado = false;
          try {
            final estado = consultar
                ? await Permission.notification.status
                : await Permission.notification.request();
            autorizado = estado.isGranted;
          } catch (_) {
            // El usuario puede reintentar desde ajustes del dispositivo.
          }
          final resultado = autorizado ? 'true' : 'false';
          try {
            await controller.runJavaScript(
              "window.dispatchEvent(new CustomEvent('acma:permiso-notificaciones', "
              "{detail:{autorizado:$resultado}}));",
            );
          } catch (_) {
            // La WebView pudo cambiar de página mientras abría los ajustes.
          }
        }());
      },
    );
    // Adjunta el selector nativo de archivos para evidencias y documentos.
    if (controller.platform is AndroidWebViewController) {
      final android = controller.platform as AndroidWebViewController;
      // Cámara y GPS se piden solo para el sitio ACMA y por solicitud real.
      unawaited(android.setOnPlatformPermissionRequest((solicitud) {
        unawaited(() async {
          final urlActual = await controller.currentUrl();
          final paginaActual = Uri.tryParse(urlActual ?? '');
          final paginaPermitida = paginaActual != null && _origen != null &&
              ConfiguracionAcma.mismoOrigen(_origen!, paginaActual);
          final soloCamara = solicitud.types.isNotEmpty &&
              solicitud.types.every((tipo) => tipo == WebViewPermissionResourceType.camera);
          if (!paginaPermitida || !soloCamara) {
            await solicitud.deny();
            return;
          }
          final permiso = await Permission.camera.request();
          if (permiso.isGranted) {
            await solicitud.grant();
          } else {
            await solicitud.deny();
          }
        }());
      }));
      unawaited(android.setGeolocationPermissionsPromptCallbacks(
        onShowPrompt: (solicitud) async {
          final origenSolicitud = Uri.tryParse(solicitud.origin);
          if (origenSolicitud == null || _origen == null ||
              !ConfiguracionAcma.mismoOrigen(_origen!, origenSolicitud)) {
            return const GeolocationPermissionsResponse(allow: false, retain: false);
          }
          var permiso = await Permission.locationWhenInUse.status;
          if (!permiso.isGranted) {
            permiso = await Permission.locationWhenInUse.request();
          }
          // El origen HTTPS ya autorizado no debe preguntar otra vez en
          // cada lectura de GPS de la misma WebView.
          return GeolocationPermissionsResponse(
              allow: permiso.isGranted, retain: permiso.isGranted);
        },
      ));
      unawaited(android.setAllowFileAccess(true));
      unawaited(android.setAllowContentAccess(true));
      unawaited(android.setOnShowFileSelector((parametros) async {
        final elegidos = await FilePicker.pickFiles(
          type: FileType.any,
        );
        if (elegidos.isEmpty) return <String>[];
        final archivos = parametros.mode == FileSelectorMode.openMultiple
            ? elegidos
            : elegidos.take(1);
        return archivos.where((archivo) => archivo.path != null)
            .map((archivo) => Uri.file(archivo.path!).toString()).toList();
      }));
    }
    setState(() {
      _origen = origen;
      _controlador = controller;
      _fallo = false;
      _progreso = 0;
    });
    // El puente tiene que estar listo ANTES de cargar la página de login.
    unawaited(Future.wait([puentePermisos, puentePush]).then((_) => controller.loadRequest(origen)));
  }


  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    super.didChangeAppLifecycleState(state);
    final controlador = _controlador;
    if (controlador == null) return;
    // Mantener la misma WebView conserva formularios sin guardar. La pausa
    // detiene GPS aunque Android no notifique visibilitychange al documento.
    if (state == AppLifecycleState.resumed) {
      unawaited(() async {
        await _publicarNotificacionesEnWeb();
        try { await controlador.runJavaScript("window.dispatchEvent(new Event('acma:resume'));"); }
        catch (_) { /* WebView todavía no disponible. */ }
      }());
    } else if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden ||
        state == AppLifecycleState.detached) {
      unawaited(controlador.runJavaScript(
        "window.dispatchEvent(new Event('acma:pause'));",
      ).catchError((_) {}));
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_tokenSub?.cancel());
    unawaited(_mensajeSub?.cancel());
    unawaited(_abrirSub?.cancel());
    super.dispose();
  }

  NavigationDecision _navegar(NavigationRequest solicitud) {
    final destino = Uri.tryParse(solicitud.url);
    if (destino == null) return NavigationDecision.prevent;
    if (destino.scheme == 'about' || destino.scheme == 'blob') {
      return NavigationDecision.navigate;
    }
    if (_origen != null && ConfiguracionAcma.mismoOrigen(_origen!, destino)) {
      return NavigationDecision.navigate;
    }
    if (const {'https', 'http', 'mailto', 'tel', 'sms', 'geo'}.contains(destino.scheme)) {
      unawaited(launchUrl(destino, mode: LaunchMode.externalApplication));
    }
    return NavigationDecision.prevent;
  }

  Future<void> _recargar() async {
    if (mounted) setState(() => _fallo = false);
    await _controlador?.reload();
  }

  Future<void> _volver() async {
    final controlador = _controlador;
    if (controlador != null && await controlador.canGoBack()) {
      await controlador.goBack();
    } else if (Platform.isAndroid) {
      await SystemNavigator.pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_controlador == null) {
      return Scaffold(
        body: SafeArea(child: Center(child: Padding(
          padding: const EdgeInsets.all(28),
          child: _PantallaAvisoAcma(
            icono: Icons.wifi_off_rounded,
            titulo: 'ACMA no está disponible',
            descripcion: 'No se pudo establecer conexión con el servicio.',
            detalle: 'Verifica tu conexión e intenta abrir ACMA otra vez.',
            accion: FilledButton.icon(
              onPressed: () {
                final servidor = ConfiguracionAcma.url;
                if (servidor != null) _abrirServidor(servidor);
              },
              icon: const Icon(Icons.refresh_rounded),
              label: const Text('Reintentar'),
            ),
          ),
        ))),
      );
    }

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (salio, _) {
        if (!salio) unawaited(_volver());
      },
      child: Scaffold(
        body: SafeArea(
          child: Stack(children: [
            WebViewWidget(controller: _controlador!),
            if (_progreso < 100 && !_fallo)
              Positioned(top: 0, left: 0, right: 0,
                child: LinearProgressIndicator(
                  value: _progreso / 100,
                  minHeight: 3,
                  color: const Color(0xFF9F2444),
                  backgroundColor: const Color(0xFFF3DEE5),
                )),
            if (_fallo)
              Positioned.fill(child: ColoredBox(
                color: const Color(0xFFF9F7FA),
                child: Center(child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: _PantallaAvisoAcma(
                    icono: Icons.wifi_off_rounded,
                    titulo: 'ACMA no está disponible',
                    descripcion: 'Revisa tu conexión e intenta nuevamente.',
                    detalle: _detalle,
                    accion: FilledButton.icon(
                      onPressed: _recargar,
                      icon: const Icon(Icons.refresh_rounded),
                      label: const Text('Reintentar'),
                    ),
                  ),
                )),
              )),
          ]),
        ),
      ),
    );
  }
}

/// Estados nativos consistentes con el nuevo diseño web; sin emojis.
class _PantallaAvisoAcma extends StatelessWidget {
  const _PantallaAvisoAcma({
    required this.icono,
    required this.titulo,
    required this.descripcion,
    required this.detalle,
    this.accion,
  });

  final IconData icono;
  final String titulo;
  final String descripcion;
  final String detalle;
  final Widget? accion;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: Colors.white,
            border: Border.all(color: const Color(0xFFF0DEE4)),
            borderRadius: BorderRadius.circular(26),
            boxShadow: const [BoxShadow(
              blurRadius: 36, offset: Offset(0, 12),
              color: Color(0x14213B64),
            )],
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 30, horizontal: 24),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Container(
                width: 60, height: 60,
                decoration: BoxDecoration(
                  color: const Color(0xFFFBE9EE),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Icon(icono, size: 29, color: const Color(0xFF9F2444)),
              ),
              const SizedBox(height: 16),
              const Text('ACMA', style: TextStyle(
                letterSpacing: 3, fontWeight: FontWeight.w900,
                fontSize: 16, color: Color(0xFF9F2444),
              )),
              const SizedBox(height: 15),
              Text(titulo, style: Theme.of(context).textTheme.titleLarge,
                  textAlign: TextAlign.center),
              const SizedBox(height: 10),
              Text(descripcion, textAlign: TextAlign.center),
              const SizedBox(height: 12),
              SelectableText(detalle, textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 12, color: Color(0xFF62748E))),
              if (accion != null) ...[
                const SizedBox(height: 24),
                accion!,
              ],
            ]),
          ),
        ),
      );
}
).hasMatch(id)) return;
    _folioPendiente = id;
    unawaited(_abrirFolioPendiente());
  }

  Future<void> _abrirFolioPendiente() async {
    final id = _folioPendiente; final c = _controlador; final base = _origen;
    if (id == null || c == null || base == null) return;
    final actual = Uri.tryParse(await c.currentUrl() ?? '');
    if (actual == null || !ConfiguracionAcma.mismoOrigen(base, actual)) return;
    _folioPendiente = null;
    await c.loadRequest(base.resolve('/folios/$id'));
  }

  Future<void> _registrarPush() async {
    if (_registrandoPush || !Platform.isAndroid) return;
    _registrandoPush = true;
    try {
      if (!await (_firebase ??= _iniciarFirebase())) return;
      final prefs = await SharedPreferences.getInstance();
      var estado = await Permission.notification.status;
      if (!estado.isGranted && !(prefs.getBool('acma.push.permiso.solicitado') ?? false)) {
        await prefs.setBool('acma.push.permiso.solicitado', true);
        estado = await Permission.notification.request();
      }
      if (!estado.isGranted) return;
      final token = await FirebaseMessaging.instance.getToken();
      final c = _controlador; final base = _origen;
      if (token == null || c == null || base == null) return;
      final actual = Uri.tryParse(await c.currentUrl() ?? '');
      if (actual == null || !ConfiguracionAcma.mismoOrigen(base, actual)) return;
      await c.runJavaScript("window.dispatchEvent(new CustomEvent('acma:token-push', {detail:{token:${jsonEncode(token)}}}));");
      await _abrirFolioPendiente();
    } catch (_) { /* Permiso o red no disponibles; sin repetir el diálogo. */ }
    finally { _registrandoPush = false; }
  }
  WebViewController? _controlador;
  int _progreso = 0;
  bool _fallo = false;
  String _detalle = 'No se pudo conectar con ACMA';
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    final destino = _origen;
    if (destino != null) {
      try {
        _abrirServidor(destino);
      } catch (_) {
        // Un plugin WebView no registrado (p. ej. test sin plataforma)
        // no debe exponer ni permitir cambiar el servidor de ACMA.
        _detalle = 'No fue posible iniciar la vista web de ACMA.';
      }
    }
  }

  /// Estado Android verificado por el sistema, no por el navegador WebView.
  /// Permite recuperar el login si una versión anterior no expuso el canal JS.
  Future<void> _publicarNotificacionesEnWeb() async {
    final controlador = _controlador;
    final base = _origen;
    if (controlador == null || base == null || !Platform.isAndroid) return;
    try {
      final uri = Uri.tryParse(await controlador.currentUrl() ?? '');
      if (uri == null || !ConfiguracionAcma.mismoOrigen(base, uri)) return;
      final estado = await Permission.notification.status;
      await controlador.runJavaScript(
        'window.__acmaNotificacionesAutorizadas = ${estado.isGranted};'
        'window.__acmaGpsNativoDisponible = true;'
        'window.__acmaAppVersion = "0.1.8";',
      );
    } catch (_) {
      // La pantalla continúa operativa: el canal nativo es la primera opción.
    }
  }


  void _abrirServidor(Uri origen) {
    if (!mounted) return;
    final controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xFFF9F7FA))
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: (valor) {
            // Evitar reconstruir toda la WebView por cada 1% de carga.
            if (mounted && (valor == 100 || valor >= _progreso + 15)) {
              setState(() => _progreso = valor);
            }
          },
          onPageStarted: (_) {
            if (mounted) setState(() { _fallo = false; _progreso = 0; });
          },
          onPageFinished: (_) {
            if (mounted && _progreso != 100) setState(() => _progreso = 100);
            unawaited(_publicarNotificacionesEnWeb());
          },
          onWebResourceError: (error) {
            if (error.isForMainFrame == true && mounted) {
              setState(() {
                _fallo = true;
                _detalle = error.description;
              });
            }
          },
          onNavigationRequest: _navegar,
        ),
      );
    // JavaScriptChannel para el permiso NATIVO de notificaciones Android.
    // El navegador WebView normalmente no expone Notification.requestPermission.
    // Nunca responder a sitios o marcos ajenos al dominio HTTPS de ACMA.
    final puentePermisos = controller.addJavaScriptChannel(
      'AcmaPermisos',
      onMessageReceived: (mensaje) {
        unawaited(() async {
          final actual = Uri.tryParse(await controller.currentUrl() ?? '');
          if (actual == null ||
              !ConfiguracionAcma.mismoOrigen(origen, actual)) {
            return;
          }
          if (mensaje.message == 'abrir_ajustes') {
            await openAppSettings();
            return;
          }
          if (mensaje.message == 'consultar_ubicacion' ||
              mensaje.message == 'solicitar_ubicacion') {
            bool autorizado = false;
            bool servicioActivo = false;
            try {
              var permiso = await Permission.locationWhenInUse.status;
              if (mensaje.message == 'solicitar_ubicacion' && !permiso.isGranted) {
                permiso = await Permission.locationWhenInUse.request();
              }
              autorizado = permiso.isGranted;
              servicioActivo = (await Permission.locationWhenInUse.serviceStatus).isEnabled;
            } catch (_) { /* No se simula autorización. */ }
            try {
              final actual = Uri.tryParse(await controller.currentUrl() ?? '');
              if (actual == null || !ConfiguracionAcma.mismoOrigen(origen, actual)) return;
              await controller.runJavaScript(
                "window.dispatchEvent(new CustomEvent('acma:estado-gps', "
                "{detail:{autorizado:$autorizado,servicioActivo:$servicioActivo}}));",
              );
            } catch (_) { /* El usuario pudo cambiar de pantalla. */ }
            return;
          }
          final consultar = mensaje.message == 'consultar_notificaciones';
          if (!consultar && mensaje.message != 'solicitar_notificaciones') {
            return;
          }
          bool autorizado = false;
          try {
            final estado = consultar
                ? await Permission.notification.status
                : await Permission.notification.request();
            autorizado = estado.isGranted;
          } catch (_) {
            // El usuario puede reintentar desde ajustes del dispositivo.
          }
          final resultado = autorizado ? 'true' : 'false';
          try {
            await controller.runJavaScript(
              "window.dispatchEvent(new CustomEvent('acma:permiso-notificaciones', "
              "{detail:{autorizado:$resultado}}));",
            );
          } catch (_) {
            // La WebView pudo cambiar de página mientras abría los ajustes.
          }
        }());
      },
    );
    // Adjunta el selector nativo de archivos para evidencias y documentos.
    if (controller.platform is AndroidWebViewController) {
      final android = controller.platform as AndroidWebViewController;
      // Cámara y GPS se piden solo para el sitio ACMA y por solicitud real.
      unawaited(android.setOnPlatformPermissionRequest((solicitud) {
        unawaited(() async {
          final urlActual = await controller.currentUrl();
          final paginaActual = Uri.tryParse(urlActual ?? '');
          final paginaPermitida = paginaActual != null && _origen != null &&
              ConfiguracionAcma.mismoOrigen(_origen!, paginaActual);
          final soloCamara = solicitud.types.isNotEmpty &&
              solicitud.types.every((tipo) => tipo == WebViewPermissionResourceType.camera);
          if (!paginaPermitida || !soloCamara) {
            await solicitud.deny();
            return;
          }
          final permiso = await Permission.camera.request();
          if (permiso.isGranted) {
            await solicitud.grant();
          } else {
            await solicitud.deny();
          }
        }());
      }));
      unawaited(android.setGeolocationPermissionsPromptCallbacks(
        onShowPrompt: (solicitud) async {
          final origenSolicitud = Uri.tryParse(solicitud.origin);
          if (origenSolicitud == null || _origen == null ||
              !ConfiguracionAcma.mismoOrigen(_origen!, origenSolicitud)) {
            return const GeolocationPermissionsResponse(allow: false, retain: false);
          }
          var permiso = await Permission.locationWhenInUse.status;
          if (!permiso.isGranted) {
            permiso = await Permission.locationWhenInUse.request();
          }
          // El origen HTTPS ya autorizado no debe preguntar otra vez en
          // cada lectura de GPS de la misma WebView.
          return GeolocationPermissionsResponse(
              allow: permiso.isGranted, retain: permiso.isGranted);
        },
      ));
      unawaited(android.setAllowFileAccess(true));
      unawaited(android.setAllowContentAccess(true));
      unawaited(android.setOnShowFileSelector((parametros) async {
        final elegidos = await FilePicker.pickFiles(
          type: FileType.any,
        );
        if (elegidos.isEmpty) return <String>[];
        final archivos = parametros.mode == FileSelectorMode.openMultiple
            ? elegidos
            : elegidos.take(1);
        return archivos.where((archivo) => archivo.path != null)
            .map((archivo) => Uri.file(archivo.path!).toString()).toList();
      }));
    }
    setState(() {
      _origen = origen;
      _controlador = controller;
      _fallo = false;
      _progreso = 0;
    });
    // El puente tiene que estar listo ANTES de cargar la página de login.
    unawaited(puentePermisos.then((_) => controller.loadRequest(origen)));
  }


  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    super.didChangeAppLifecycleState(state);
    final controlador = _controlador;
    if (controlador == null) return;
    // Mantener la misma WebView conserva formularios sin guardar. La pausa
    // detiene GPS aunque Android no notifique visibilitychange al documento.
    if (state == AppLifecycleState.resumed) {
      unawaited(() async {
        await _publicarNotificacionesEnWeb();
        try { await controlador.runJavaScript("window.dispatchEvent(new Event('acma:resume'));"); }
        catch (_) { /* WebView todavía no disponible. */ }
      }());
    } else if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden ||
        state == AppLifecycleState.detached) {
      unawaited(controlador.runJavaScript(
        "window.dispatchEvent(new Event('acma:pause'));",
      ).catchError((_) {}));
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  NavigationDecision _navegar(NavigationRequest solicitud) {
    final destino = Uri.tryParse(solicitud.url);
    if (destino == null) return NavigationDecision.prevent;
    if (destino.scheme == 'about' || destino.scheme == 'blob') {
      return NavigationDecision.navigate;
    }
    if (_origen != null && ConfiguracionAcma.mismoOrigen(_origen!, destino)) {
      return NavigationDecision.navigate;
    }
    if (const {'https', 'http', 'mailto', 'tel', 'sms', 'geo'}.contains(destino.scheme)) {
      unawaited(launchUrl(destino, mode: LaunchMode.externalApplication));
    }
    return NavigationDecision.prevent;
  }

  Future<void> _recargar() async {
    if (mounted) setState(() => _fallo = false);
    await _controlador?.reload();
  }

  Future<void> _volver() async {
    final controlador = _controlador;
    if (controlador != null && await controlador.canGoBack()) {
      await controlador.goBack();
    } else if (Platform.isAndroid) {
      await SystemNavigator.pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_controlador == null) {
      return Scaffold(
        body: SafeArea(child: Center(child: Padding(
          padding: const EdgeInsets.all(28),
          child: _PantallaAvisoAcma(
            icono: Icons.wifi_off_rounded,
            titulo: 'ACMA no está disponible',
            descripcion: 'No se pudo establecer conexión con el servicio.',
            detalle: 'Verifica tu conexión e intenta abrir ACMA otra vez.',
            accion: FilledButton.icon(
              onPressed: () {
                final servidor = ConfiguracionAcma.url;
                if (servidor != null) _abrirServidor(servidor);
              },
              icon: const Icon(Icons.refresh_rounded),
              label: const Text('Reintentar'),
            ),
          ),
        ))),
      );
    }

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (salio, _) {
        if (!salio) unawaited(_volver());
      },
      child: Scaffold(
        body: SafeArea(
          child: Stack(children: [
            WebViewWidget(controller: _controlador!),
            if (_progreso < 100 && !_fallo)
              Positioned(top: 0, left: 0, right: 0,
                child: LinearProgressIndicator(
                  value: _progreso / 100,
                  minHeight: 3,
                  color: const Color(0xFF9F2444),
                  backgroundColor: const Color(0xFFF3DEE5),
                )),
            if (_fallo)
              Positioned.fill(child: ColoredBox(
                color: const Color(0xFFF9F7FA),
                child: Center(child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: _PantallaAvisoAcma(
                    icono: Icons.wifi_off_rounded,
                    titulo: 'ACMA no está disponible',
                    descripcion: 'Revisa tu conexión e intenta nuevamente.',
                    detalle: _detalle,
                    accion: FilledButton.icon(
                      onPressed: _recargar,
                      icon: const Icon(Icons.refresh_rounded),
                      label: const Text('Reintentar'),
                    ),
                  ),
                )),
              )),
          ]),
        ),
      ),
    );
  }
}

/// Estados nativos consistentes con el nuevo diseño web; sin emojis.
class _PantallaAvisoAcma extends StatelessWidget {
  const _PantallaAvisoAcma({
    required this.icono,
    required this.titulo,
    required this.descripcion,
    required this.detalle,
    this.accion,
  });

  final IconData icono;
  final String titulo;
  final String descripcion;
  final String detalle;
  final Widget? accion;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: Colors.white,
            border: Border.all(color: const Color(0xFFF0DEE4)),
            borderRadius: BorderRadius.circular(26),
            boxShadow: const [BoxShadow(
              blurRadius: 36, offset: Offset(0, 12),
              color: Color(0x14213B64),
            )],
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 30, horizontal: 24),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Container(
                width: 60, height: 60,
                decoration: BoxDecoration(
                  color: const Color(0xFFFBE9EE),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Icon(icono, size: 29, color: const Color(0xFF9F2444)),
              ),
              const SizedBox(height: 16),
              const Text('ACMA', style: TextStyle(
                letterSpacing: 3, fontWeight: FontWeight.w900,
                fontSize: 16, color: Color(0xFF9F2444),
              )),
              const SizedBox(height: 15),
              Text(titulo, style: Theme.of(context).textTheme.titleLarge,
                  textAlign: TextAlign.center),
              const SizedBox(height: 10),
              Text(descripcion, textAlign: TextAlign.center),
              const SizedBox(height: 12),
              SelectableText(detalle, textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 12, color: Color(0xFF62748E))),
              if (accion != null) ...[
                const SizedBox(height: 24),
                accion!,
              ],
            ]),
          ),
        ),
      );
}
