const { app, BrowserWindow } = require('electron');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

const place = window => {
  window.setPosition(-20000, -20000);
  window.setSkipTaskbar(true);
  window.showInactive();
};

BrowserWindow.prototype.show = function show() {
  place(this);
};
BrowserWindow.prototype.focus = function focus() {};
