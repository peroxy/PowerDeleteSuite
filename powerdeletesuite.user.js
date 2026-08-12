// ==UserScript==
// @name         Power Delete Suite
// @namespace    pds
// @version      1.5
// @description  Add a hardened Power Delete Suite button to the Reddit overview page.
// @author       ObiDriftKenobi
// @match        https://old.reddit.com/user/*/overview
// @match        https://old.reddit.com/u/*/overview
// @grant        none
// ==/UserScript==

(function () {
  "use strict";

  var expectedSha256 =
    "cdb1cc3acbd323e605ae9f147dbc0772a746a6a57b1caec9558abe42e98c1abf";
  var scriptUrl =
    "https://raw.githubusercontent.com/peroxy/PowerDeleteSuite/master/powerdeletesuite.js?sha256=" +
    expectedSha256;

  function sha256(source) {
    return crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(source))
      .then(function (digest) {
        return Array.from(new Uint8Array(digest))
          .map(function (byte) {
            return byte.toString(16).padStart(2, "0");
          })
          .join("");
      });
  }

  function loadPowerDeleteSuite() {
    window.bookmarkver = "1.5";
    fetch(scriptUrl, { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("GitHub returned HTTP " + response.status);
        }
        return response.text();
      })
      .then(function (source) {
        return sha256(source).then(function (actualSha256) {
          if (actualSha256 !== expectedSha256) {
            throw new Error("integrity check failed");
          }
          return source;
        });
      })
      .then(function (source) {
        var script = document.createElement("script");
        script.id = "pd-script";
        script.textContent = source;
        document.head.appendChild(script);
      })
      .catch(function (error) {
        console.error("Power Delete Suite was blocked", error);
        alert("Power Delete Suite was blocked: " + error.message);
      });
  }

  var headerLinks = document.querySelector("#header-bottom-right ul.flat-list");
  if (!headerLinks || document.querySelector("#pd-delete")) {
    return;
  }

  var item = document.createElement("li");
  var link = document.createElement("a");
  link.id = "pd-delete";
  link.href = "#";
  link.textContent = "PDS";
  link.addEventListener("click", function (event) {
    event.preventDefault();
    loadPowerDeleteSuite();
  });
  item.appendChild(link);
  headerLinks.appendChild(item);
})();
