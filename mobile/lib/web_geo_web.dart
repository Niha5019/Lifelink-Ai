// ignore: avoid_web_libraries_in_flutter
import 'dart:html' as html;
import 'dart:async';

Future<Map<String, dynamic>> getBrowserGpsFix() async {
  final geo = html.window.navigator.geolocation;
  try {
    final pos = await geo.getCurrentPosition(
      enableHighAccuracy: true,
      timeout: const Duration(seconds: 8),
      maximumAge: const Duration(seconds: 15),
    );
    final coords = pos.coords;
    if (coords == null || coords.latitude == null || coords.longitude == null) {
      return {
        'ok': false,
        'denied': false,
        'error': 'GPS coordinates unavailable.',
      };
    }
    return {
      'ok': true,
      'lat': coords.latitude!.toDouble(),
      'lon': coords.longitude!.toDouble(),
      'accuracy': coords.accuracy?.toDouble(),
    };
  } on html.PositionError catch (err) {
    if (err.code == 1) {
      return {
        'ok': false,
        'denied': true,
        'error': 'Location permission is blocked in browser settings. Click the lock/location icon in the address bar, set Location to Allow, and try Fetch GPS again.',
      };
    }
    // High-accuracy GPS on laptops/desktops often times out or fails; retry standard Wi-Fi/network location.
    try {
      final fallbackPos = await geo.getCurrentPosition(
        enableHighAccuracy: false,
        timeout: const Duration(seconds: 8),
        maximumAge: const Duration(minutes: 2),
      );
      final coords = fallbackPos.coords;
      if (coords != null && coords.latitude != null && coords.longitude != null) {
        return {
          'ok': true,
          'lat': coords.latitude!.toDouble(),
          'lon': coords.longitude!.toDouble(),
          'accuracy': coords.accuracy?.toDouble(),
        };
      }
    } catch (_) {}

    return {
      'ok': false,
      'denied': false,
      'error': 'Unable to fetch GPS signal (${err.message ?? 'unavailable'}). Check browser/Windows Location Services or enter coordinates manually.',
    };
  } catch (e) {
    return {
      'ok': false,
      'denied': false,
      'error': 'GPS access failed ($e).',
    };
  }
}

StreamSubscription<dynamic>? watchBrowserGps({
  required void Function(double lat, double lon) onFix,
  required void Function(String error, bool denied) onError,
}) {
  final geo = html.window.navigator.geolocation;
  return geo
      .watchPosition(
        enableHighAccuracy: true,
        timeout: const Duration(seconds: 15),
        maximumAge: const Duration(seconds: 4),
      )
      .listen(
        (pos) {
          final coords = pos.coords;
          if (coords != null && coords.latitude != null && coords.longitude != null) {
            onFix(coords.latitude!.toDouble(), coords.longitude!.toDouble());
          }
        },
        onError: (err) {
          if (err is html.PositionError) {
            final denied = err.code == 1;
            onError(
              denied
                  ? 'Location permission denied. Live sharing stopped.'
                  : 'GPS signal unavailable (${err.message ?? 'error'}).',
              denied,
            );
          } else {
            onError('GPS tracking interrupted ($err).', false);
          }
        },
      );
}

Future<Map<String, dynamic>?> pickLocalReportFile() {
  final completer = Completer<Map<String, dynamic>?>();
  final input = html.FileUploadInputElement()..accept = '.pdf,.jpg,.jpeg,.png,.txt,.csv,.json';
  input.onChange.listen((_) {
    final files = input.files;
    if (files == null || files.isEmpty) {
      if (!completer.isCompleted) completer.complete(null);
      return;
    }
    final file = files.first;
    const maxBytes = 10 * 1024 * 1024;
    final sizeKb = (file.size / 1024).toStringAsFixed(1);
    final sizeLabel = file.size >= 1024 * 1024
        ? '${(file.size / (1024 * 1024)).toStringAsFixed(2)} MB'
        : '$sizeKb KB';

    if (file.size > maxBytes) {
      if (!completer.isCompleted) {
        completer.complete({
          'error': 'File "${file.name}" ($sizeLabel) exceeds the 10 MB upload limit.',
        });
      }
      return;
    }

    final nameLower = file.name.toLowerCase();
    final isTextReadable =
        nameLower.endsWith('.txt') || nameLower.endsWith('.csv') || nameLower.endsWith('.json') || file.type.startsWith('text/');

    String resolvedMime = file.type.trim().toLowerCase();
    if (resolvedMime == 'image/jpg') resolvedMime = 'image/jpeg';
    if (resolvedMime.isEmpty) {
      if (nameLower.endsWith('.pdf')) resolvedMime = 'application/pdf';
      else if (nameLower.endsWith('.png')) resolvedMime = 'image/png';
      else if (nameLower.endsWith('.jpg') || nameLower.endsWith('.jpeg')) resolvedMime = 'image/jpeg';
    }

    final isSupportedBinary =
        resolvedMime == 'application/pdf' || resolvedMime == 'image/jpeg' || resolvedMime == 'image/png';

    if (!isTextReadable && !isSupportedBinary) {
      if (!completer.isCompleted) {
        completer.complete({
          'error': 'Unsupported file type "${file.name}". Please upload PDF, JPG, JPEG, PNG, or TXT.',
        });
      }
      return;
    }

    final reader = html.FileReader();
    reader.onLoadEnd.listen((_) {
      if (completer.isCompleted) return;
      if (isTextReadable) {
        completer.complete({
          'name': file.name,
          'sizeLabel': sizeLabel,
          'mimeType': 'text/plain',
          'text': (reader.result ?? '').toString(),
          'fileBase64': '',
          'binaryNotice': false,
        });
      } else {
        final dataUrl = (reader.result ?? '').toString();
        final commaIdx = dataUrl.indexOf(',');
        final b64 = commaIdx >= 0 ? dataUrl.substring(commaIdx + 1) : dataUrl;
        completer.complete({
          'name': file.name,
          'sizeLabel': sizeLabel,
          'mimeType': resolvedMime,
          'text': '',
          'fileBase64': b64,
          'binaryNotice': false,
        });
      }
    });
    reader.onError.listen((_) {
      if (!completer.isCompleted) {
        completer.complete({
          'error': 'Unable to read "${file.name}". Please try selecting the file again.',
        });
      }
    });

    if (isTextReadable) {
      reader.readAsText(file);
    } else {
      reader.readAsDataUrl(file);
    }
  });
  input.click();
  return completer.future;
}
