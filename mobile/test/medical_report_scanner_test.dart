import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:mobile/main.dart';

class _ScannerTestAuth extends AuthProvider {
  @override
  String get token => '';

  @override
  bool get isAuthenticated => true;

  @override
  Map<String, dynamic>? get user => {'_id': 'u1', 'name': 'Test Patient', 'age': 31, 'gender': 'Female'};

  @override
  Future<void> autoDetectRealTimeGpsLocation() async {}

  @override
  Future<void> fetchCurrentUser() async {}

  @override
  void initSocket() {}
}

void main() {
  testWidgets('AnalyzerTab preserves manual entry, patient context, privacy notice, and PDF/image upload',
      (WidgetTester tester) async {
    final auth = _ScannerTestAuth();

    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>.value(
        value: auth,
        child: MaterialApp(
          theme: ThemeData.dark(),
          home: const AnalyzerTab(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('AI Medical Report Scanner'), findsOneWidget);
    expect(find.textContaining('Private & Educational'), findsOneWidget);
    expect(find.text('Upload Medical Report (PDF, JPG, JPEG, PNG)'), findsWidgets);
    expect(find.textContaining('Manual Report Entry'), findsOneWidget);
    expect(find.text('Scan & Explain Medical Report'), findsOneWidget);
    expect(find.text('31'), findsOneWidget); // Pre-populated from profile context
    expect(find.text('Female'), findsOneWidget);
  });

  testWidgets('buildMedicalReportAnalysisView displays statuses, concern levels, emergency warnings, and missing info',
      (WidgetTester tester) async {
    final sampleAnalysis = {
      'reportSummary': 'Urgent medical review recommended',
      'overallSummaryText': 'Your hemoglobin is low and potassium is critically high.',
      'urgentCareRequired': true,
      'emergencyWarningSigns': ['Serum potassium of 6.4 mEq/L requires urgent medical review.'],
      'missingInformation': ['Fasting status was not provided for lipid/glucose checks.'],
      'parameters': [
        {
          'name': 'Hemoglobin',
          'value': '10.4',
          'unit': 'g/dL',
          'referenceRange': '12.0 - 15.5',
          'referenceRangeSource': 'Printed on report',
          'status': 'Low',
          'concernLevel': 'Moderate concern',
          'simpleExplanation': 'Hemoglobin carries oxygen in your red blood cells.',
          'possibleReasons': ['Low iron intake', 'Recent blood loss'],
        },
        {
          'name': 'Potassium',
          'value': '6.4',
          'unit': 'mEq/L',
          'referenceRange': '3.5 - 5.1',
          'referenceRangeSource': 'Printed on report',
          'status': 'Critical / Requires urgent medical attention',
          'concernLevel': 'High concern',
          'simpleExplanation': 'Potassium supports heart and muscle electrical balance.',
          'possibleReasons': ['Kidney clearance issues', 'Medication or sample effect'],
        },
      ],
      'precautionsAndLifestyle': ['Stay hydrated as advised by your doctor and avoid high-potassium supplements.'],
      'whenToConsultDoctor': 'Seek urgent evaluation promptly due to critical potassium elevation.',
      'nextStepsAndFollowUp': 'Repeat electrolyte check with your doctor to rule out sample hemolysis.',
      'questionsForDoctor': ['Should we repeat potassium testing urgently?'],
      'educationalDisclaimer': 'Educational assistance only — not a medical diagnosis or prescription.',
    };

    await tester.pumpWidget(
      MaterialApp(
        theme: ThemeData.dark(),
        home: Scaffold(
          body: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Builder(builder: (ctx) => buildMedicalReportAnalysisView(ctx, sampleAnalysis)),
          ),
        ),
      ),
    );

    expect(find.text('Urgent Medical Attention Recommended'), findsOneWidget);
    expect(find.text('Urgent medical review recommended'), findsOneWidget);
    expect(find.text('Critical / Requires urgent medical attention'), findsOneWidget);
    expect(find.text('Low'), findsOneWidget);
    expect(find.text('Moderate concern'), findsOneWidget);
    expect(find.text('High concern'), findsOneWidget);
    expect(find.textContaining('Missing Essential Information'), findsOneWidget);
    expect(find.textContaining('Precautions, Diet & Lifestyle'), findsOneWidget);
    expect(find.textContaining('Doctor Consultation & Follow-Up Next Steps'), findsOneWidget);
  });
}
