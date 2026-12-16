import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

class _MockActiveRequestsHttpOverrides extends HttpOverrides {
  final Map<String, dynamic> activeResponse;
  final Map<String, dynamic> sendOtpResponse;

  _MockActiveRequestsHttpOverrides({
    required this.activeResponse,
    required this.sendOtpResponse,
  });

  @override
  HttpClient createHttpClient(SecurityContext? context) {
    return _MockHttpClient(activeResponse: activeResponse, sendOtpResponse: sendOtpResponse);
  }
}

class _MockHttpClient implements HttpClient {
  final Map<String, dynamic> activeResponse;
  final Map<String, dynamic> sendOtpResponse;
  _MockHttpClient({required this.activeResponse, required this.sendOtpResponse});

  @override
  Future<HttpClientRequest> openUrl(String method, Uri url) async {
    final path = url.path;
    if (path.endsWith('/requests/active')) {
      return _MockHttpClientRequest(200, jsonEncode(activeResponse));
    }
    if (path.endsWith('/send-confirmation-otp')) {
      return _MockHttpClientRequest(200, jsonEncode(sendOtpResponse));
    }
    if (path.endsWith('/patient-confirm')) {
      return _MockHttpClientRequest(
        200,
        jsonEncode({
          'success': true,
          'status': 'Patient Confirmed',
          'message': 'OTP verified! Donation status updated to Patient Confirmed.',
          'confirmedAt': '2026-12-16T12:00:00.000Z',
        }),
      );
    }
    return _MockHttpClientRequest(200, jsonEncode({'success': true}));
  }

  @override
  Future<HttpClientRequest> getUrl(Uri url) => openUrl('GET', url);

  @override
  Future<HttpClientRequest> postUrl(Uri url) => openUrl('POST', url);

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _MockHttpClientRequest implements HttpClientRequest {
  final int _statusCode;
  final String _body;
  _MockHttpClientRequest(this._statusCode, this._body);

  @override
  final HttpHeaders headers = _MockHttpHeaders();

  @override
  bool followRedirects = true;
  @override
  int maxRedirects = 5;
  @override
  int contentLength = -1;
  @override
  bool persistentConnection = false;

  @override
  void add(List<int> data) {}

  @override
  Future<dynamic> addStream(Stream<List<int>> stream) => stream.drain<void>();

  @override
  Future<HttpClientResponse> get done async => close();

  @override
  Future<HttpClientResponse> close() async => _MockHttpClientResponse(_statusCode, _body);

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _MockHttpHeaders implements HttpHeaders {
  @override
  void set(String name, Object value, {bool preserveHeaderCase = false}) {}
  @override
  void add(String name, Object value, {bool preserveHeaderCase = false}) {}
  @override
  void forEach(void Function(String name, List<String> values) action) {}
  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _MockHttpClientResponse extends Stream<List<int>> implements HttpClientResponse {
  final int _statusCode;
  final String _body;
  _MockHttpClientResponse(this._statusCode, this._body);

  @override
  int get statusCode => _statusCode;
  @override
  String get reasonPhrase => 'OK';
  @override
  int get contentLength => utf8.encode(_body).length;
  @override
  HttpHeaders get headers => _MockHttpHeaders();
  @override
  bool get isRedirect => false;
  @override
  List<RedirectInfo> get redirects => const [];
  @override
  bool get persistentConnection => false;
  @override
  HttpClientResponseCompressionState get compressionState => HttpClientResponseCompressionState.notCompressed;

  @override
  StreamSubscription<List<int>> listen(
    void Function(List<int> event)? onData, {
    Function? onError,
    void Function()? onDone,
    bool? cancelOnError,
  }) {
    return Stream<List<int>>.fromIterable([utf8.encode(_body)]).listen(
      onData,
      onError: onError,
      onDone: onDone,
      cancelOnError: cancelOnError,
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _PatientTestAuth extends AuthProvider {
  @override
  String get token => 'patient-tok';

  @override
  bool get isAuthenticated => true;

  @override
  bool get isUser => true;

  @override
  bool get isDonor => false;

  @override
  Map<String, dynamic>? get user => {
        'id': 'patient_1',
        '_id': 'patient_1',
        'name': 'Patient Test',
        'role': 'REQUEST_BLOOD_USER',
        'bloodGroup': 'O+',
      };

  @override
  Future<void> autoDetectRealTimeGpsLocation() async {}

  @override
  Future<void> fetchCurrentUser() async {}

  @override
  void initSocket() {}
}

void main() {
  group('Patient Confirmation UI Components', () {
    testWidgets('buildDonorConfirmationStatsCard shows Patient Confirmed, Pending Confirmation, and Next Eligible Date', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.dark(),
          home: Scaffold(
            body: Padding(
              padding: const EdgeInsets.all(16),
              child: buildDonorConfirmationStatsCard(
                confirmedCount: 2,
                pendingCount: 1,
                eligibility: {
                  'lastDonationDate': '2026-12-16T10:00:00.000Z',
                  'nextEligibleDate': '2027-03-16T10:00:00.000Z',
                  'nextEligibleDateFormatted': '16/03/2027',
                  'isCooldownComplete': false,
                },
              ),
            ),
          ),
        ),
      );

      expect(find.text('Patient Donation Confirmations'), findsOneWidget);
      expect(find.text('2'), findsOneWidget);
      expect(find.text('1'), findsOneWidget);
      expect(find.text('16/03/2027'), findsOneWidget);
      expect(find.text('Patient Confirmed'), findsOneWidget);
      expect(find.text('Pending Confirmation'), findsOneWidget);
      expect(find.text('Next Eligible Date'), findsOneWidget);
      expect(find.textContaining('Hospital Verified'), findsNothing);
    });

    test('formatConfirmDateTime formats ISO timestamps cleanly', () {
      final formatted = formatConfirmDateTime('2026-12-16T10:30:00.000Z');
      expect(formatted, isNotEmpty);
      expect(formatted.contains('/'), isTrue);
      expect(formatConfirmDateTime(''), isEmpty);
    });

    testWidgets('View Details shows Confirm Blood Received for own Accepted request even when legacy requesterConfirmed was set', (tester) async {
      final auth = _PatientTestAuth();

      final acceptedReq = {
        'id': 'req_accepted_1',
        'patientName': 'Ramesh',
        'bloodGroup': 'O+',
        'unitsRequired': 1,
        'hospitalName': 'Apollo Hospital',
        'locationName': 'Chennai',
        'distance': 2.0,
        'urgency': 'High',
        'status': 'Accepted',
        'requesterId': 'patient_1',
        'acceptedDonorId': 'donor_1',
        'acceptedDonorName': 'Suresh Donor',
        'completionVerification': {
          'donorConfirmed': true,
          'requesterConfirmed': true,
          'staffVerified': false,
        },
      };

      bool triggered = false;
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: auth,
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: Scaffold(
              body: Builder(
                builder: (ctx) => ElevatedButton(
                  onPressed: () => showBloodRequestPreviewModal(
                    ctx,
                    acceptedReq,
                    onConfirmBloodReceived: () => triggered = true,
                  ),
                  child: const Text('Open Details'),
                ),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open Details'));
      await tester.pumpAndSettle();

      expect(find.text('Confirm Blood Received'), findsOneWidget);
      await tester.tap(find.text('Confirm Blood Received'));
      await tester.pumpAndSettle();
      expect(triggered, isTrue);
    });

    testWidgets('MyBloodRequestsTab renders CONFIRM BLOOD RECEIVED on Accepted card and opens OTP confirmation screen', (tester) async {
      final previousOverrides = HttpOverrides.current;
      HttpOverrides.global = _MockActiveRequestsHttpOverrides(
        activeResponse: {
          'success': true,
          'requests': [
            {
              '_id': '6b22638bf84dfc4cf15d7ced',
              'patientName': 'Niha',
              'requester': {'_id': 'patient_1', 'name': 'Niha'},
              'acceptedDonor': {'_id': 'donor_1', 'name': 'Niharika', 'bloodGroup': 'O+'},
              'acceptedDonors': [
                {
                  'donor': {'_id': 'donor_1', 'name': 'Niharika', 'bloodGroup': 'O+'},
                  'status': 'Accepted',
                  'acceptedAt': '2026-12-16T10:15:39.503Z',
                }
              ],
              'bloodGroup': 'O+',
              'unitsRequired': 2,
              'urgency': 'Normal',
              'hospitalName': 'saveetha hospital',
              'hospitalAddress': 'Chennai',
              'status': 'Accepted',
              'completionVerification': {
                'patientConfirmationStatus': 'Pending',
                'donorConfirmed': true,
                'requesterConfirmed': true,
                'staffVerified': false,
              },
              'createdAt': '2026-12-16T10:10:19.237Z',
            }
          ],
        },
        sendOtpResponse: {
          'success': true,
          'message': 'Confirmation OTP sent to Niharika\'s registered email (re***@gmail.com). Valid for 5 minutes.',
          'maskedEmail': 're***@gmail.com',
          'remainingAttempts': 3,
          'selectedDonorId': 'donor_1',
        },
      );

      addTearDown(() {
        HttpOverrides.global = previousOverrides;
      });

      final auth = _PatientTestAuth();
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: auth,
          child: MaterialApp(
            theme: ThemeData.dark(),
            home: const MyBloodRequestsTab(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Pending Patient Confirmation'), findsOneWidget);
      expect(find.text('CONFIRM BLOOD RECEIVED'), findsOneWidget);
      expect(find.text('NOT RECEIVED'), findsOneWidget);

      await tester.ensureVisible(find.text('CONFIRM BLOOD RECEIVED'));
      await tester.tap(find.text('CONFIRM BLOOD RECEIVED'));
      await tester.pumpAndSettle();

      expect(find.text('Confirm Blood Received (OTP)'), findsOneWidget);
      expect(find.text('Enter 6-digit OTP'), findsWidgets);
      expect(find.text('Verify OTP'), findsOneWidget);

      final dialogOtpField = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(dialogOtpField, '654321');
      await tester.tap(find.text('Verify OTP'));
      await tester.pumpAndSettle();

      expect(find.text('OTP verified! Donation status updated to Patient Confirmed.'), findsOneWidget);
    });
  });
}
