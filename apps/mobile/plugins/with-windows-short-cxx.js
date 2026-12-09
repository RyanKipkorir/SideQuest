/**
 * Windows-only build fix. Native libraries (react-native-worklets, reanimated, …) compile C++ with
 * CMake + Ninja into `<library>/android/.cxx`. Ninja nests the absolute source path inside that
 * folder, which blows past Windows' 260-character MAX_PATH when the project lives in a deep folder
 * ("ninja: error: mkdir(...): No such file or directory").
 *
 * This moves every Android library's CMake staging folder to a short absolute path
 * (default C:/sq-cxx/<project>, override with SIDEQUEST_CXX_DIR). No effect on macOS/Linux.
 */
const { withProjectBuildGradle } = require('expo/config-plugins');

const MARKER = '// @sidequest/windows-short-cxx';

const snippet = `
${MARKER}
if (System.getProperty('os.name').toLowerCase().contains('windows')) {
  def shortCxxRoot = System.getenv('SIDEQUEST_CXX_DIR') ?: 'C:/sq-cxx'
  def shortenCxx = { p ->
    try {
      p.android.externalNativeBuild.cmake.buildStagingDirectory = new File(shortCxxRoot, p.name)
    } catch (Exception e) {
      // Projects configured before the root script can no longer change it; they are skipped.
      logger.info("windows-short-cxx: skipped \${p.name}")
    }
  }
  subprojects { p ->
    p.plugins.withId('com.android.library') { shortenCxx(p) }
    p.plugins.withId('com.android.application') { shortenCxx(p) }
  }
}
`;

module.exports = function withWindowsShortCxx(config) {
  return withProjectBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARKER)) {
      cfg.modResults.contents += snippet;
    }
    return cfg;
  });
};
