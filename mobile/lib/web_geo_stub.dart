import 'dart:async';
import 'dart:io' show Platform;
import 'package:geolocator/geolocator.dart';

Future<Map<String, dynamic>> getBrowserGpsFix() async {
  if (Platform.environment.containsKey('FLUTTER_TEST')) {
    return {
      'ok': false,
      'denied': false,
      'disabled': false,
      'error': 'Current GPS coordinates are unavailable. Please check Location Services and retry.',
    };
  }
  try {
    final bool serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) {
      return {
        'ok': false,
        'denied': false,
        'disabled': true,
        'error': 'GPS location services are disabled. Please turn on device Location / GPS and tap Refresh Location.',
      };
    }

    LocationPermission permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }

    if (permission == LocationPermission.denied || permission == LocationPermission.deniedForever) {
      return {
        'ok': false,
        'denied': true,
        'disabled': false,
        'error': permission == LocationPermission.deniedForever
            ? 'Location permission is permanently denied. Enable Location access in app settings and retry.'
            : 'Location permission denied. Allow GPS access to discover nearby hospitals and live navigation.',
      };
    }

    final Position pos = await Geolocator.getCurrentPosition(
      locationSettings: const LocationSettings(
        accuracy: LocationAccuracy.high,
        timeLimit: Duration(seconds: 10),
      ),
    );

    return {
      'ok': true,
      'lat': pos.latitude,
      'lon': pos.longitude,
      'accuracy': pos.accuracy,
    };
  } catch (e) {
    return {
      'ok': false,
      'denied': false,
      'disabled': false,
      'error': 'Unable to fetch GPS location ($e). Check Location Services and retry.',
    };
  }
}

StreamSubscription<dynamic>? watchBrowserGps({
  required void Function(double lat, double lon) onFix,
  required void Function(String error, bool denied) onError,
}) {
  try {
    return Geolocator.getPositionStream(
      locationSettings: const LocationSettings(
        accuracy: LocationAccuracy.bestForNavigation,
        distanceFilter: 15,
      ),
    ).listen(
      (pos) => onFix(pos.latitude, pos.longitude),
      onError: (err) {
        final msg = err.toString().toLowerCase();
        final denied = msg.contains('denied') || msg.contains('permission');
        onError(
          denied
              ? 'Location permission denied. Live navigation tracking stopped.'
              : 'GPS signal interrupted ($err).',
          denied,
        );
      },
    );
  } catch (_) {
    return null;
  }
}

Future<Map<String, dynamic>?> pickLocalReportFile() async {
  return null;
}
