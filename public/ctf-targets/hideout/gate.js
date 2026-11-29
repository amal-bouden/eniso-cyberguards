var _0x4a03 = ["Z2gwc3RfQTAz", "c3AzM2xzX3IzdjNuXzMwQQ==", "0473701c15414651422b0033585d40041e475b6c1c0029541a6f0018406c031f72034322"];

function _0x1f(s) { return s.split("").reverse().join(""); }

function _0x2e(h, k) {
  var o = "";
  for (var i = 0; i < h.length / 2; i++) {
    o += String.fromCharCode(parseInt(h.substr(i * 2, 2), 16) ^ k.charCodeAt(i % k.length));
  }
  return o;
}

document.getElementById("f").addEventListener("submit", function (e) {
  e.preventDefault();
  var u = document.getElementById("u").value;
  var p = document.getElementById("p").value;
  var out = document.getElementById("out");
  if (u === atob(_0x4a03[0]) && _0x1f(p) === atob(_0x4a03[1])) {
    out.textContent = "> welcome home, ghost.\n> " + _0x2e(_0x4a03[2], p);
  } else {
    out.textContent = "> access denied. ghosts only.";
  }
});
