import 'dart:convert';

Map<String, dynamic>? loadStoredAuthSession() => null;

void saveStoredAuthSession(String token, Map<String, dynamic> user) {}

void clearStoredAuthSession() {}

void clearPasswordResetUrlFromBrowser() {}

String encodeStoredUser(Map<String, dynamic> user) => jsonEncode(user);
