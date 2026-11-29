/* heart3d.js · splash hero — procedural crystal glass heart.
   No bow / no horizontal stripe. A volumetric golden-white "18" sits
   STRICTLY INSIDE the heart (z=0), in the same THREE.Group, the glass
   is depthWrite:false + translucent so the number shines through from
   inside and moves as one piece. Zero external assets. */
(function () {
  "use strict";
  if (!window.THREE || !window.Lib3D) return;
  var T = window.THREE;
  var L = window.Lib3D;

  var container = document.getElementById("hero-3d");
  if (!container) return;

  L.whenVisible(container, function () {
    var stage = new L.Stage(container, { camZ: 5.2, camY: 0.04, exposure: 1.14 });
    if (!stage.ok) return;

    /* translucent pink glass; no depth write so the 3D number reads clearly */
    var heartMat = new T.MeshPhysicalMaterial({
      color: 0xff9fb2,
      transmission: 0.93, transparent: true, opacity: 0.42,
      roughness: 0.035, metalness: 0.0,
      ior: 1.48, thickness: 0.75,
      clearcoat: 1.0, clearcoatRoughness: 0.04,
      emissive: 0x3a0016, emissiveIntensity: 0.35,
      attenuationColor: new T.Color(0xff4d8d), attenuationDistance: 2.4,
      envMapIntensity: 1.5, side: T.FrontSide,
      depthWrite: false
    });

    /* clean perfectly-smooth puffy translucent pink heart, no wrap ribbon, no bow.
       core:false removes the inner pink shell that used to hide the "18". */
    var built = L.buildCrystalHeart({ scale: 1.0, wrap: false, bow: false, core: false, material: heartMat });
    var group = built.group;
    group.position.y = 0.02;
    stage.add(group);

    /* volumetric golden "18", strictly INSIDE the heart at z=0, same group */
    var number18 = L.buildNumber18({ size: 2.0, z: 0 });
    group.add(number18);

    /* warm key light makes the golden digits glow through the pink glass */
    var numLight = new T.PointLight(0xffe0a0, 4.2, 6, 2);
    numLight.position.set(0.2, 0.15, 1.4);
    stage.add(numLight);
    var numLight2 = new T.PointLight(0xffb347, 2.2, 5, 2);
    numLight2.position.set(-0.4, -0.3, 0.8);
    stage.add(numLight2);

    var sparks = L.buildSparks(28, { rMin: 1.75, rMax: 2.6, size: 0.08 });
    stage.add(sparks.points);

    var reduced = stage.reduced;

    stage.onFrame(function (t) {
      var floatAmp = reduced ? 0.02 : 0.06;
      group.position.y = 0.02 + Math.sin(t * 0.85) * floatAmp;

      var sway = reduced ? 0.015 : 0.1;
      group.rotation.y = stage.smooth.x * 0.45 + Math.sin(t * 0.5) * sway;
      group.rotation.x = -stage.smooth.y * 0.25 + Math.sin(t * 0.68) * sway * 0.35;
      group.rotation.z = Math.sin(t * 0.4) * sway * 0.2;

      /* number18Group is a child of the same group; moves/rotates as one piece */
      sparks.update(t);
    });

    container.classList.add("is-live");
  });
})();
