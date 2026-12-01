// atem-connection imports this optional native renderer even for basic switcher control.
// ptzIP does not generate multiviewer labels, so keep installers free of native font binaries.
exports.NewMemoryFace = function NewMemoryFace() {
  throw new Error('ATEM multiviewer label rendering is not included in ptzIP.');
};
