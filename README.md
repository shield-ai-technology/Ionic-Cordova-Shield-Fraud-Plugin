# Cordova Shield Fraud Plugin

Cordova Plugin for Shield Fraud (www.shield.com)

Cordova Shield Fraud Plugin helps developers to assess malicious activities performed on mobile devices and return risk intelligence based on user's behaviour. It collects device's fingerprint, social metrics and network information. 


## Requirements

- iOS: cordova-ios 8 or newer. The plugin builds through Swift Package Manager (`package="swift"`) and resolves the native ShieldFraud SDK from [shieldfraud-spm](https://github.com/shield-ai-technology/shieldfraud-spm).
- Capacitor 7, 8 and 9 apps that use Swift Package Manager are supported.

## Upgrading from 2.x

3.0.0 moves the iOS SDK from CocoaPods to Swift Package Manager (from iOS SDK 2.3.0, ShieldFraud is no longer published to CocoaPods).

- Upgrade to cordova-ios 8 before moving to 3.0.0. Apps on cordova-ios 7 should stay on 2.6.x.
