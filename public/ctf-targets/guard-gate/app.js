// CyberGuards // gate controller
(function () {
  var ghost = [
    "   .-.",
    "  (o o)   boo.",
    "  | O \\",
    "   \\   \\",
    "    `~~~'"
  ].join("\n");

  var p3 = String.fromCharCode(49, 115, 95, 112, 48, 119, 51, 114, 125);

  console.log("%c" + ghost, "color:#38bdf8;font-family:monospace;font-size:14px");
  console.log("%cpart 3/3 : " + p3, "color:#38bdf8;font-size:16px;font-weight:bold");

  document.querySelector(".lock").addEventListener("click", function () {
    this.textContent = "[ STILL LOCKED ]";
  });
})();
