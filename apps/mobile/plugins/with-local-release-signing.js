/**
 * Local release builds signed with the same key as EAS, so a build made on this computer installs
 * over the EAS build on a phone. Reads apps/mobile/credentials.json (downloaded with
 * `eas credentials` → "credentials.json: Download credentials from EAS"). That file and the keystore
 * are git-ignored, so EAS's own servers never see them and sign builds as before.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// @sidequest/local-release-signing';

const snippet = `
${MARKER}
def sqCredentialsFile = rootProject.file('../credentials.json')
if (sqCredentialsFile.exists()) {
  def sqKeystore = new groovy.json.JsonSlurper().parse(sqCredentialsFile).android.keystore
  android.signingConfigs.create('sqLocalRelease') {
    storeFile rootProject.file('../' + sqKeystore.keystorePath)
    storePassword sqKeystore.keystorePassword
    keyAlias sqKeystore.keyAlias
    keyPassword sqKeystore.keyPassword
  }
  android.buildTypes.release.signingConfig android.signingConfigs.sqLocalRelease
}
`;

module.exports = function withLocalReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARKER)) cfg.modResults.contents += snippet;
    return cfg;
  });
};
