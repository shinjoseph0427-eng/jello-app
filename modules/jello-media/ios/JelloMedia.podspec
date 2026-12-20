Pod::Spec.new do |s|
  s.name = 'JelloMedia'
  s.version = '1.0.0'
  s.summary = 'On-device clip trimming, posters and Rewind composition for Jello'
  s.homepage = 'https://jellotwosides.com'
  s.license = { :type => 'MIT' }
  s.author = 'Jello'
  s.source = { :git => 'https://github.com/shinjoseph0427-eng/jello-app.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'QuartzCore', 'UIKit'
  s.source_files = '*.swift'
end
