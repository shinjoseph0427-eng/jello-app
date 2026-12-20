const { execFileSync } = require('node:child_process');

const { EAS_BUILD_PLATFORM, EAS_BUILD_PROFILE } = process.env;
if (EAS_BUILD_PLATFORM === 'ios' && ['production', 'testflight'].includes(EAS_BUILD_PROFILE)) {
  const sdk = execFileSync('xcrun', ['--sdk', 'iphoneos', '--show-sdk-version'], {
    encoding: 'utf8',
  }).trim();

  if (!/^\d+(\.\d+)+$/.test(sdk) || Number(sdk.split('.')[0]) < 27) {
    throw new Error(`The ${EAS_BUILD_PROFILE} profile requires iOS SDK 27 or later. Found ${sdk}.`);
  }

  console.log(`iOS release SDK verified: ${sdk}`);
}
