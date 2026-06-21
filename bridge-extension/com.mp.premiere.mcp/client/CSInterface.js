/**
 * Minimal, faithful CSInterface shim for CEP 12 (Premiere Pro 2025).
 *
 * Implements only what the bridge needs (evalScript, getSystemPath,
 * getHostEnvironment) by delegating to the CEP-injected `window.__adobe_cep__`
 * object. This avoids shipping the full ~900-line Adobe file while staying
 * behaviourally compatible for our use. Drop in Adobe's official
 * CEP_12.x/CSInterface.js instead if you prefer the complete API.
 */
function SystemPath() {}
SystemPath.USER_DATA = "userData";
SystemPath.COMMON_FILES = "commonFiles";
SystemPath.MY_DOCUMENTS = "myDocuments";
SystemPath.APPLICATION = "application";
SystemPath.EXTENSION = "extension";
SystemPath.HOST_APPLICATION = "hostApplication";

function CSInterface() {}

CSInterface.prototype.hostEnvironment = (function () {
  try {
    return JSON.parse(window.__adobe_cep__.getHostEnvironment());
  } catch (e) {
    return undefined;
  }
})();

CSInterface.prototype.getOSInformation = function () {
  var userAgent = navigator.userAgent;
  if (userAgent.indexOf("Windows") > -1 || userAgent.indexOf("Win") > -1) return "Windows";
  if (userAgent.indexOf("Mac") > -1) return "Mac";
  return "Unknown";
};

CSInterface.prototype.getSystemPath = function (pathType) {
  if (!window.__adobe_cep__) return "";
  var path = decodeURIComponent(window.__adobe_cep__.getSystemPath(pathType));
  var os = this.getOSInformation();
  if (os === "Windows") path = path.replace("file:///", "");
  else if (os === "Mac") path = path.replace("file://", "");
  return path;
};

CSInterface.prototype.evalScript = function (script, callback) {
  if (callback === null || callback === undefined) {
    callback = function () {};
  }
  window.__adobe_cep__.evalScript(script, callback);
};

CSInterface.prototype.getHostEnvironment = function () {
  try {
    return JSON.parse(window.__adobe_cep__.getHostEnvironment());
  } catch (e) {
    return {};
  }
};

CSInterface.prototype.getApplicationID = function () {
  var env = this.getHostEnvironment();
  return env ? env.appId : "";
};

CSInterface.prototype.closeExtension = function () {
  try { window.__adobe_cep__.closeExtension(); } catch (e) {}
};
