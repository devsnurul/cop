const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const contracts = path.resolve(__dirname, "../../packages/contracts");
const config = getDefaultConfig(__dirname);

config.watchFolders = [contracts];
// Only this folder's packages, so nothing from the website's node_modules gets into the app.
config.resolver.nodeModulesPaths = [path.resolve(__dirname, "node_modules")];

const WEB_MOCKS = new Set(["expo-secure-store", "expo-web-browser"]);
config.resolver.resolveRequest = (context, name, platform) => {
  if (name === "@cop/contracts") return { type: "sourceFile", filePath: path.join(contracts, "src/index.ts") };
  // The contracts are outside this folder, so their copy of zod would come from the root.
  if (name === "zod") return context.resolveRequest({ ...context, originModulePath: path.join(__dirname, "index.ts") }, name, platform);
  // The web build exists only for tests and screenshots. A phone never gets these.
  if (platform === "web" && WEB_MOCKS.has(name)) return { type: "sourceFile", filePath: path.join(__dirname, `test/web-mocks/${name}.ts`) };
  return context.resolveRequest(context, name, platform);
};

module.exports = config;
