import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/main.dart';

void main() {
  group('Donor Cooldown & Eligibility Summary Card', () {
    testWidgets('shows exact cooldown message and countdown when cooldown active', (tester) async {
      final eligibility = {
        'isCooldownComplete': false,
        'pendingMedicalScreening': false,
        'isEligible': false,
        'daysRemaining': 45,
        'lastDonationDateFormatted': '01/11/2026',
        'nextEligibleDateFormatted': '30/01/2027',
        'statusLabel': 'Cooldown Active (45 days remaining)',
        'cooldownMessage':
            'You have recently donated blood. Your next donation eligibility date is 30/01/2027. Please wait until your cooldown period is completed.',
        'countdownMessage': 'You can donate again in 45 days.',
      };

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.dark(),
          home: Scaffold(
            body: buildDonorEligibilitySummaryCard(eligibility: eligibility),
          ),
        ),
      );

      expect(find.text('Last Donation Date'), findsOneWidget);
      expect(find.text('01/11/2026'), findsOneWidget);
      expect(find.text('Next Eligible Donation Date'), findsOneWidget);
      expect(find.text('30/01/2027'), findsOneWidget);
      expect(find.text('45 day(s)'), findsOneWidget);
      expect(
        find.text(
          'You have recently donated blood. Your next donation eligibility date is 30/01/2027. Please wait until your cooldown period is completed.',
        ),
        findsOneWidget,
      );
      expect(find.text('You can donate again in 45 days.'), findsOneWidget);
    });

    testWidgets('shows pending medical screening notice without auto-clearing after cooldown finishes', (tester) async {
      final eligibility = {
        'isCooldownComplete': true,
        'pendingMedicalScreening': true,
        'isEligible': false,
        'daysRemaining': 0,
        'lastDonationDateFormatted': '01/08/2026',
        'nextEligibleDateFormatted': '30/10/2026',
        'statusLabel': 'Donation interval completed – pending medical screening',
      };

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.dark(),
          home: Scaffold(
            body: buildDonorEligibilitySummaryCard(eligibility: eligibility),
          ),
        ),
      );

      expect(find.text('01/08/2026'), findsOneWidget);
      expect(find.text('30/10/2026'), findsOneWidget);
      expect(find.text('0 days'), findsOneWidget);
      expect(find.text('Medical Screening'), findsOneWidget);
      expect(
        find.text('Donation interval completed – pending medical screening by qualified blood-centre staff.'),
        findsOneWidget,
      );
    });

    testWidgets('does not invent dates when no completed donation exists', (tester) async {
      final eligibility = {
        'isCooldownComplete': true,
        'pendingMedicalScreening': false,
        'isEligible': true,
        'daysRemaining': 0,
        'lastDonationDate': null,
        'nextEligibleDate': null,
        'statusLabel': 'Eligible to Donate',
      };

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.dark(),
          home: Scaffold(
            body: buildDonorEligibilitySummaryCard(eligibility: eligibility),
          ),
        ),
      );

      expect(find.text('No completed donation recorded'), findsOneWidget);
      expect(find.text('Not applicable yet'), findsOneWidget);
      expect(find.text('N/A'), findsOneWidget);
      expect(find.text('Eligible'), findsOneWidget);
    });
  });
}
