import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {phonePresentationMetrics,needsPhoneViewportRepair,phoneResponsiveMediaWidth} from "../src/lib/phonePresentation.js";

test("installed iPhone stays in handset presentation even with a 980px layout viewport", () => {
  const phone = phonePresentationMetrics({
    screen: {width:390,height:844},
    innerWidth:980,
    visualViewport:{width:390},
    navigator:{userAgent:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",maxTouchPoints:5},
  });
  assert.deepEqual(phone,{phone:true,width:390});
});

test("desktop user-agent mode on a touch phone still uses physical handset width", () => {
  const phone = phonePresentationMetrics({
    screen:{width:414,height:896},
    innerWidth:980,
    visualViewport:{width:414},
    navigator:{userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X)",maxTouchPoints:5},
  });
  assert.deepEqual(phone,{phone:true,width:414});
});

test("iPad retains the approved laptop navigation, including portrait mode", () => {
  for (const [width,height] of [[834,1194],[1194,834],[768,1024]]) {
    const result=phonePresentationMetrics({
      screen:{width,height},
      innerWidth:width,
      visualViewport:{width},
      navigator:{userAgent:"Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)",maxTouchPoints:5},
    });
    assert.deepEqual(result,{phone:false,width:null});
  }
});

test("ordinary desktop and narrow desktop windows do not pretend to be iPhones", () => {
  for(const innerWidth of [390,1440]) {
    const result=phonePresentationMetrics({
      screen:{width:1440,height:900},
      innerWidth,visualViewport:{width:innerWidth},
      navigator:{userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X)",maxTouchPoints:0},
    });
    assert.deepEqual(result,{phone:false,width:null});
  }
});

test("WebKit's restored 980px PWA viewport is detected without confusing pinch zoom", () => {
  const stale={
    screen:{width:390,height:844},
    innerWidth:980,
    visualViewport:{width:390},
    navigator:{userAgent:"Mozilla/5.0 (iPhone)",maxTouchPoints:5},
  };
  assert.equal(needsPhoneViewportRepair(stale),true);
  assert.equal(needsPhoneViewportRepair({...stale,innerWidth:390,visualViewport:{width:290}}),false);
  assert.equal(needsPhoneViewportRepair({...stale,screen:{width:834,height:1194},navigator:{userAgent:"Mozilla/5.0 (iPad)",maxTouchPoints:5}}),false);
});


test("landscape phone retains handset rules without cropping its wide physical frame", () => {
  const landscape = {
    screen: {width:844,height:390}, innerWidth:844, visualViewport:{width:844},
    navigator:{userAgent:"Mozilla/5.0 (iPhone)",maxTouchPoints:5},
  };
  const dimensions=phonePresentationMetrics(landscape);
  assert.deepEqual(dimensions,{phone:true,width:844});
  assert.equal(phoneResponsiveMediaWidth(landscape,dimensions),390);
  assert.equal(phoneResponsiveMediaWidth({...landscape,screen:{width:390,height:844}}),390);
});

test("pinch zoom cannot change the app frame or its responsive composition", () => {
  const zoomed={
    screen:{width:390,height:844}, innerWidth:390, visualViewport:{width:240},
    navigator:{userAgent:"Mozilla/5.0 (iPhone)",maxTouchPoints:5},
  };
  assert.deepEqual(phonePresentationMetrics(zoomed),{phone:true,width:390});
  assert.equal(phoneResponsiveMediaWidth(zoomed),390);
  assert.equal(needsPhoneViewportRepair(zoomed),false);
});


test("installed phone receives a new service worker and a safe update prompt", () => {
  const worker=readFileSync("public/sw.js","utf8");
  const registration=readFileSync("src/resilience/registerServiceWorker.js","utf8");
  const status=readFileSync("src/resilience/PwaStatus.jsx","utf8");
  assert.match(worker,/ceac-shell-v5-auth-routine-phone-20261204/);
  assert.match(registration,/registration\.update\(\)/);
  assert.match(status,/SKIP_WAITING/);
  assert.match(status,/controllerchange/);
});
