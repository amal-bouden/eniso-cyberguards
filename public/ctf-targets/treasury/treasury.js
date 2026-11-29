// CyberGuards // treasury session check
(function () {
  "use strict";

  // tiny sha256 (public domain)
  function sha256(ascii) {
    function rightRotate(value, amount) { return (value >>> amount) | (value << (32 - amount)); }
    var maxWord = Math.pow(2, 32), result = "", words = [], i, j;
    var asciiBitLength = ascii.length * 8;
    var hash = sha256.h = sha256.h || [], k = sha256.k = sha256.k || [], primeCounter = k.length;
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (i = 0; i < 313; i += candidate) { isComposite[i] = candidate; }
        hash[primeCounter] = (Math.pow(candidate, .5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += "\x80";
    while (ascii.length % 64 - 56) ascii += "\x00";
    for (i = 0; i < ascii.length; i++) {
      j = ascii.charCodeAt(i);
      if (j >> 8) return "";
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = (asciiBitLength);
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), oldHash = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2], a = hash[0], e = hash[4];
        var temp1 = hash[7] + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] +
          (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
            w[i - 7] + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0);
        var temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) { hash[i] = (hash[i] + oldHash[i]) | 0; }
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? 0 : "") + b.toString(16);
      }
    }
    return result;
  }

  var EXPECTED = "34ee0888a4394579b6420c908d9e016916c7a74ee2f5172798e3e2795dfdff66";
  var SEALED = "9ea833050277d67740afb3850c0b6f126cb2fe372699bfd901ba";
  var COOKIE = "cg_session";
  var COOKIE_PATH = "/ctf-targets/treasury";

  function getCookie(name) {
    var m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function setGuest() {
    var v = btoa(JSON.stringify({ user: "guest", role: "member" }));
    document.cookie = COOKIE + "=" + v + "; path=" + COOKIE_PATH + "; SameSite=Lax";
    return v;
  }

  function unseal(user, role) {
    var key = sha256(user + "|" + role + "|ledger"), out = "";
    for (var i = 0; i < SEALED.length / 2; i++) {
      out += String.fromCharCode(parseInt(SEALED.substr(i * 2, 2), 16) ^ parseInt(key.substr(i * 2, 2), 16));
    }
    return out;
  }

  var raw = getCookie(COOKIE) || setGuest();
  var session;
  try { session = JSON.parse(atob(raw)); } catch (e) { session = { user: "???", role: "corrupted" }; }
  var user = String(session.user || "").trim().toLowerCase();
  var role = String(session.role || "").trim().toLowerCase();
  document.getElementById("who").textContent = user + " (" + role + ")";

  if (sha256(user + "|" + role) === EXPECTED) {
    document.getElementById("denied").hidden = true;
    document.getElementById("ledger").hidden = false;
    document.getElementById("flag").textContent = unseal(user, role);
  }
})();
