import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

class _NoGpsAuthProvider extends AuthProvider {
  @override
  String get token => '';

  @override
  double get userLat => 0.0;

  @override
  double get userLon => 0.0;

  @override
  String get userAddress => '';
}

class _SavedGpsAuthProvider extends AuthProvider {
  @override
  String get token => 'test-token';

  @override
  double get userLat => 13.0291;

  @override
  double get userLon => 80.0349;

  @override
  String get userAddress => 'Porur, Chennai, Tamil Nadu, 600116';
}

class _FakeHttpOverrides extends HttpOverrides {
  final String jsonPayload;
  _FakeHttpOverrides(this.jsonPayload);

  @override
  HttpClient createHttpClient(SecurityContext? context) {
    return _StubHttpClient(jsonPayload);
  }
}

class _StubHttpClient implements HttpClient {
  final String jsonPayload;
  _StubHttpClient(this.jsonPayload);

  @override
  bool autoUncompress = true;

  @override
  Duration? connectionTimeout;

  @override
  Duration idleTimeout = const Duration(seconds: 15);

  @override
  int? maxConnectionsPerHost;

  @override
  String? userAgent;

  @override
  Future<HttpClientRequest> openUrl(String method, Uri url) async {
    return _StubHttpClientRequest(url, jsonPayload);
  }

  @override
  Future<HttpClientRequest> getUrl(Uri url) => openUrl('GET', url);

  @override
  void close({bool force = false}) {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubHttpClientRequest implements HttpClientRequest {
  @override
  final Uri uri;
  final String jsonPayload;
  final _headers = _StubHttpHeaders();

  _StubHttpClientRequest(this.uri, this.jsonPayload);

  @override
  HttpHeaders get headers => _headers;

  @override
  bool bufferOutput = true;

  @override
  int contentLength = -1;

  @override
  Encoding encoding = utf8;

  @override
  bool followRedirects = true;

  @override
  int maxRedirects = 5;

  @override
  bool persistentConnection = true;

  @override
  Future<void> addStream(Stream<List<int>> stream) async {
    await stream.drain<void>();
  }

  @override
  Future<HttpClientResponse> close() async => _StubHttpClientResponse(jsonPayload);

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubHttpHeaders implements HttpHeaders {
  @override
  void add(String name, Object value, {bool preserveHeaderCase = false}) {}

  @override
  void set(String name, Object value, {bool preserveHeaderCase = false}) {}

  @override
  void forEach(void Function(String name, List<String> values) action) {}

  @override
  String? value(String name) => null;

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _StubHttpClientResponse extends Stream<List<int>> implements HttpClientResponse {
  final String jsonPayload;
  _StubHttpClientResponse(this.jsonPayload);

  @override
  int get statusCode => 200;

  @override
  String get reasonPhrase => 'OK';

  @override
  int get contentLength => utf8.encode(jsonPayload).length;

  @override
  bool get persistentConnection => false;

  @override
  bool get isRedirect => false;

  @override
  List<RedirectInfo> get redirects => const [];

  @override
  HttpHeaders get headers => _StubHttpHeaders();

  @override
  HttpClientResponseCompressionState get compressionState => HttpClientResponseCompressionState.notCompressed;

  @override
  StreamSubscription<List<int>> listen(
    void Function(List<int> event)? onData, {
    Function? onError,
    void Function()? onDone,
    bool? cancelOnError,
  }) {
    return Stream<List<int>>.fromIterable([utf8.encode(jsonPayload)]).listen(
      onData,
      onError: onError,
      onDone: onDone,
      cancelOnError: cancelOnError,
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  group('Nearby Blood Banks & Navigation Screen', () {
    testWidgets('shows GPS unavailable state, 5/10/25 km options, and Blood Needed / Donate Blood modes', (tester) async {
      tester.view.physicalSize = const Size(360, 640);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>(
          create: (_) => _NoGpsAuthProvider(),
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const BloodBanksTab(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(find.text('Nearby Hospitals & Blood Banks'), findsOneWidget);
      expect(find.text('GPS Signal Unavailable'), findsOneWidget);
      expect(find.text('Retry'), findsOneWidget);
      expect(find.text('Refresh Location'), findsNWidgets(2));
      expect(find.text('List View (0)'), findsOneWidget);
      expect(find.text('Map View'), findsOneWidget);
      expect(find.text('5 km'), findsOneWidget);
      expect(find.text('10 km'), findsOneWidget);
      expect(find.text('25 km'), findsOneWidget);
      expect(find.text('Hospitals'), findsOneWidget);
      expect(find.text('Blood Banks'), findsOneWidget);
      expect(find.text('Donation Centres'), findsOneWidget);
      expect(find.text('🩸 Blood Availability'), findsOneWidget);
      expect(find.text('🚨 Blood Requirements'), findsOneWidget);
    });

    testWidgets('defaults to clean dark Directory List View, separates Blood Availability & Requirements, disables missing phone Call button, supports Map View without overflow', (tester) async {
      tester.view.physicalSize = const Size(360, 640);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final payload = jsonEncode({
        'success': true,
        'provider': 'openstreetmap',
        'fromCache': false,
        'lastUpdatedAt': DateTime.now().toUtc().toIso8601String(),
        'externalInventoryConnected': false,
        'userReadableAddress': 'Porur, Chennai, Tamil Nadu, 600116',
        'centers': [
          {
            'id': 'osm:node:101',
            'name': 'Sri Ramachandra Medical Centre',
            'facilityType': 'Hospital',
            'address': '1 Ramachandra Nagar, Porur, Chennai, Tamil Nadu, 600116',
            'phone': '+91 44 4592 8500',
            'openingHours': '24/7',
            'bookingIntegrated': false,
            'lat': 13.038,
            'lon': 80.144,
            'distance': 1.4,
            'inventoryVerified': false,
            'stock': {},
          },
          {
            'id': 'osm:node:102',
            'name': 'Thiruvallur District Blood Bank',
            'facilityType': 'BloodBank',
            'address': 'Main Bazaar Road, Poonamallee, Chennai, Tamil Nadu, 600056',
            'phone': '',
            'openingHours': '',
            'bookingIntegrated': false,
            'lat': 13.047,
            'lon': 80.095,
            'distance': 2.6,
            'inventoryVerified': false,
            'stock': {},
          },
        ],
        'bloodRequirements': [],
        'verifiedInventoryMatches': 0,
      });

      final prevOverrides = HttpOverrides.current;
      HttpOverrides.global = _FakeHttpOverrides(payload);
      addTearDown(() => HttpOverrides.global = prevOverrides);

      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>(
          create: (_) => _SavedGpsAuthProvider(),
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const BloodBanksTab(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(find.text('Nearby Hospitals & Blood Banks'), findsOneWidget);
      expect(find.text('Porur, Chennai, Tamil Nadu, 600116'), findsOneWidget);
      expect(find.text('List View (2)'), findsOneWidget);
      expect(find.text('Sri Ramachandra Medical Centre'), findsOneWidget);
      expect(find.text('📍 1 Ramachandra Nagar, Porur, Chennai, Tamil Nadu, 600116'), findsOneWidget);
      expect(find.text('📞 +91 44 4592 8500'), findsOneWidget);
      expect(find.text('Get Directions'), findsWidgets);

      final firstCallButton = tester.widget<ElevatedButton>(
        find.ancestor(of: find.text('Call'), matching: find.byType(ElevatedButton)).first,
      );
      expect(firstCallButton.onPressed, isNotNull);

      // Scroll smoothly down ListView to check missing phone card & disabled Call button
      await tester.drag(find.byType(ListView), const Offset(0, -350));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('Thiruvallur District Blood Bank'), findsOneWidget);
      expect(find.text('📞 Phone number not available'), findsOneWidget);

      final disabledCallButton = tester.widget<ElevatedButton>(
        find.ancestor(of: find.text('Call'), matching: find.byType(ElevatedButton)).last,
      );
      expect(disabledCallButton.onPressed, isNull);

      // Check separate Blood Availability mode shows honest unverified message
      await tester.tap(find.text('🩸 Blood Availability'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('Availability not verified'), findsWidgets);

      // Check separate Blood Requirements empty message
      await tester.ensureVisible(find.text('🚨 Blood Requirements'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('🚨 Blood Requirements'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('No verified active requirements'), findsOneWidget);

      // Return to Directory, search & test Empty State (Expand Radius + Retry)
      await tester.ensureVisible(find.text('🏥 Directory'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('🏥 Directory'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'NonexistentXYZHospital');
      await tester.pumpAndSettle();
      expect(find.text('Expand Radius'), findsOneWidget);
      expect(find.text('Retry'), findsOneWidget);

      // Clear search, check Ramachandra match & toggle Map View
      await tester.enterText(find.byType(TextField), 'Ramachandra');
      await tester.pumpAndSettle();
      expect(find.text('Sri Ramachandra Medical Centre'), findsOneWidget);
      expect(find.text('Thiruvallur District Blood Bank'), findsNothing);
      expect(find.text('List View (1)'), findsOneWidget);

      await tester.tap(find.text('Map View'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('Hospital'), findsOneWidget);
      expect(find.text('Blood Bank'), findsOneWidget);

      // Desktop layout verification (1280x800) with zero overflow
      tester.view.physicalSize = const Size(1280, 800);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });

    testWidgets('NearbyFacilitiesMapPainter renders hospitals, blood banks, donation centres, and route polyline', (tester) async {
      final facilities = [
        {
          'id': 'osm:node:1',
          'name': 'City Hospital',
          'facilityType': 'Hospital',
          'lat': 13.035,
          'lon': 80.042,
          'distance': 1.2,
        },
        {
          'id': 'osm:node:2',
          'name': 'Red Cross Blood Bank',
          'facilityType': 'BloodBank',
          'lat': 13.040,
          'lon': 80.050,
          'distance': 2.1,
        },
        {
          'id': 'osm:node:3',
          'name': 'Voluntary Blood Donation Centre',
          'facilityType': 'DonationCentre',
          'lat': 13.045,
          'lon': 80.055,
          'distance': 2.8,
        },
      ];

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.dark(),
          home: Scaffold(
            body: SizedBox(
              width: 360,
              height: 220,
              child: CustomPaint(
                painter: NearbyFacilitiesMapPainter(
                  userLat: 13.0291,
                  userLon: 80.0349,
                  facilities: facilities,
                  selectedFacilityId: 'osm:node:2',
                  routePolyline: const [
                    [13.0291, 80.0349],
                    [13.0350, 80.0420],
                    [13.0400, 80.0500],
                  ],
                ),
              ),
            ),
          ),
        ),
      );

      expect(find.byType(CustomPaint), findsWidgets);
    });
  });
}
