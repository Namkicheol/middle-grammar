/* World-space scenery for the coastal, hill, and snow courses. */
(function () {
  'use strict';

  const lapLength = 1800;

  function polygon(ctx, points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    ctx.closePath();
    ctx.fill();
  }

  function rectangle(ctx, x, y, width, height, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  }

  function stroke(ctx, points, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    ctx.stroke();
  }

  function lighthouse(ctx) {
    polygon(ctx, [[-42, 0], [-34, -148], [34, -148], [43, 0]], '#f8e9cf');
    polygon(ctx, [[-38, -53], [-36, -90], [37, -90], [39, -53]], '#c94d44');
    polygon(ctx, [[13, 0], [11, -148], [34, -148], [43, 0]], '#93685244');
    rectangle(ctx, -48, -152, 96, 10, '#514d5b');
    rectangle(ctx, -32, -181, 64, 28, '#ffdf88');
    for (const x of [-32, -4, 24]) rectangle(ctx, x, -181, 7, 28, '#635154');
    polygon(ctx, [[-43, -180], [0, -214], [43, -180]], '#b8403f');
    rectangle(ctx, -11, -28, 22, 28, '#3c5063');
  }

  function harbor(ctx) {
    rectangle(ctx, -89, -65, 178, 65, '#dba67a');
    rectangle(ctx, -82, -61, 164, 22, '#314e60');
    ctx.fillStyle = '#fff2d5';
    ctx.textAlign = 'center';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText('MARINA', 0, -45);
    for (let x = -72; x <= 72; x += 36) {
      rectangle(ctx, x - 9, -30, 19, 30, '#365e66');
      rectangle(ctx, x - 12, -32, 24, 4, '#f3d2a6');
    }
    polygon(ctx, [[-103, -65], [-67, -102], [69, -102], [103, -65]], '#876063');
    stroke(ctx, [[-88, -80], [89, -80]], '#c59482', 3);
  }

  function seaCliff(ctx) {
    polygon(ctx, [[-137, 1], [-105, -69], [-64, -79], [-46, -116], [38, -108], [91, -78], [120, -18], [146, 1]], '#a68c78');
    polygon(ctx, [[-125, 0], [-94, -37], [-68, -45], [-27, -111], [9, -109], [-41, -13], [1, 0]], '#ccad87');
    polygon(ctx, [[-108, -66], [-64, -79], [-46, -116], [38, -108], [91, -78], [52, -77], [12, -91], [-33, -91]], '#879753');
    stroke(ctx, [[-95, -28], [-44, -48], [5, -49], [52, -38], [99, -45]], '#d9ba96', 4);
  }

  function windmill(ctx, at, distance) {
    polygon(ctx, [[-39, 0], [-27, -118], [28, -118], [40, 0]], '#e8d5ae');
    polygon(ctx, [[12, 0], [9, -118], [28, -118], [40, 0]], '#ccb38c');
    polygon(ctx, [[-36, -116], [0, -164], [38, -116]], '#713e43');
    rectangle(ctx, -10, -32, 20, 32, '#674841');
    ctx.save();
    ctx.translate(0, -118);
    ctx.rotate((distance - at) * .012);
    for (let i = 0; i < 4; i++) {
      stroke(ctx, [[0, 0], [0, -81]], '#593e3d', 4);
      polygon(ctx, [[0, -16], [0, -78], [22, -78], [13, -27]], '#fff0c5');
      stroke(ctx, [[5, -75], [5, -36]], '#9c735e', 2);
      ctx.rotate(Math.PI / 2);
    }
    ctx.restore();
    rectangle(ctx, -6, -124, 12, 12, '#804d46');
  }

  function farm(ctx) {
    rectangle(ctx, -73, -60, 141, 60, '#e4c690');
    polygon(ctx, [[-87, -58], [-20, -111], [84, -58]], '#a45b4d');
    rectangle(ctx, -41, -46, 40, 46, '#7c5048');
    stroke(ctx, [[-40, -43], [-2, -3]], '#edd1a6', 4);
    stroke(ctx, [[-40, -3], [-2, -43]], '#edd1a6', 4);
    for (const x of [20, 44]) rectangle(ctx, x, -43, 16, 19, '#426260');
    for (const [x, y] of [[-104, -13], [91, 0], [123, -7]]) {
      rectangle(ctx, x - 4, y - 31, 8, 31, '#795d49');
      ctx.fillStyle = '#729454';
      ctx.beginPath();
      ctx.ellipse(x, y - 50, 25, 34, 0, 0, 7);
      ctx.fill();
      rectangle(ctx, x + 7, y - 53, 7, 7, '#bd5e48');
    }
  }

  function viaduct(ctx) {
    const width = 260, height = 90, archWidth = 43, archHeight = 59;
    ctx.fillStyle = '#b19d80';
    ctx.beginPath();
    ctx.rect(-width / 2, -height, width, height);
    for (let x = -102; x <= 102; x += 51) {
      ctx.moveTo(x - archWidth / 2, 0);
      ctx.lineTo(x - archWidth / 2, -32);
      ctx.quadraticCurveTo(x, -archHeight - 11, x + archWidth / 2, -32);
      ctx.lineTo(x + archWidth / 2, 0);
      ctx.closePath();
    }
    ctx.fill('evenodd');
    rectangle(ctx, -137, -98, 274, 9, '#867961');
    for (let x = -123; x <= 123; x += 16) rectangle(ctx, x, -77, 11, 3, '#d7bfa0');
  }

  function lodge(ctx) {
    rectangle(ctx, -86, -81, 172, 81, '#764f48');
    rectangle(ctx, -78, -81, 158, 30, '#b28a69');
    rectangle(ctx, 39, -128, 18, 46, '#806f68');
    rectangle(ctx, 35, -131, 26, 7, '#effaff');
    polygon(ctx, [[-101, -74], [0, -145], [102, -74]], '#b7dbea');
    polygon(ctx, [[-101, -80], [0, -145], [103, -81], [73, -87], [43, -99], [18, -97], [1, -108], [-27, -102], [-51, -87]], '#f5fdff');
    rectangle(ctx, -13, -44, 26, 44, '#434c62');
    for (const x of [-62, 39]) {
      rectangle(ctx, x, -51, 24, 25, '#ffda91');
      rectangle(ctx, x + 11, -51, 3, 25, '#a16b57');
    }
  }

  function skiStation(ctx) {
    rectangle(ctx, -60, -46, 105, 46, '#697082');
    polygon(ctx, [[-70, -44], [-25, -78], [51, -51], [48, -42]], '#ebf9ff');
    rectangle(ctx, -51, -33, 29, 30, '#b4d3de');
    rectangle(ctx, -12, -33, 49, 15, '#303e58');
    ctx.fillStyle = '#dceff6';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('LIFT', 13, -21);
  }

  function lift(ctx) {
    rectangle(ctx, -7, -156, 14, 156, '#637d92');
    stroke(ctx, [[-16, 0], [0, -150], [17, 0]], '#8ea7b8', 5);
    rectangle(ctx, -43, -159, 86, 7, '#40576c');
    stroke(ctx, [[-138, -137], [-38, -157], [39, -159], [160, -202]], '#526e83', 3);
    for (const [x, y] of [[-93, -147], [93, -180]]) {
      stroke(ctx, [[x, y], [x, y + 17]], '#53697e', 3);
      rectangle(ctx, x - 16, y + 16, 32, 23, '#a3444c');
      rectangle(ctx, x - 12, y + 19, 24, 11, '#cdebf2');
    }
  }

  // Key landmarks are anchored to different stretches and sides of each lap.
  const landmarks = {
    coastal: [[105, -1.75, lighthouse], [490, 1.8, harbor], [915, -2.03, seaCliff], [1410, 1.8, harbor]],
    hill: [[132, 1.78, windmill], [505, -1.82, farm], [995, 2.05, viaduct], [1500, -1.8, windmill]],
    snow: [[125, -1.8, lodge], [480, 1.88, skiStation], [820, 1.8, lift], [1150, -1.9, lift], [1500, 1.85, lodge]]
  };
  const snowRidges = [
    { roughness: .85, color: '#9fbfd9', peaks: [[0, .68], [.12, .44], [.21, .24], [.3, .63], [.39, .48], [.52, .09], [.66, .55], [.77, .23], [.89, .67], [1, .52]] },
    { roughness: .5, color: '#c1dbea', peaks: [[0, .86], [.12, .58], [.25, .76], [.35, .43], [.49, .83], [.58, .51], [.71, .74], [.85, .44], [1, .72]] }
  ];

  function drawBackdrop(ctx, { map, width, horizon, distance, lane }) {
    // The snowy route has no panorama asset. Layer distant ridges behind the trees.
    if (map !== 'snow') return;
    const drift = Math.sin(distance * Math.PI * 2 / lapLength) * width * .06 - lane * width * .022;
    for (const { roughness, color, peaks } of snowRidges) {
      const ridge = peaks.map(([x, y]) => [width * (x * 1.3 - .15) + drift * roughness, horizon * y]);
      polygon(ctx, [...ridge, [width * 1.2, horizon + 2], [-width * .2, horizon + 2]], color);
      for (let i = 1; i < ridge.length - 1; i++) {
        const [x, y] = ridge[i];
        if (y > horizon * .58 || ridge[i - 1][1] < y || ridge[i + 1][1] < y) continue;
        const left = (x + ridge[i - 1][0]) / 2;
        const right = (x + ridge[i + 1][0]) / 2;
        polygon(ctx, [[left, (y + ridge[i - 1][1]) / 2], [x, y], [right, (y + ridge[i + 1][1]) / 2], [x, y + horizon * .12]], '#f4fcff');
      }
    }
  }

  function drawRoadside(ctx, { map, point, distance, viewDepth }) {
    const course = landmarks[map];
    if (!course) return;
    const visible = [];
    const lap = Math.floor(distance / lapLength);
    for (const [offset, side, draw] of course) {
      let at = lap * lapLength + offset;
      if (at < distance - 5) at += lapLength;
      if (at > distance + viewDepth) continue;
      visible.push({ at, side, draw });
    }
    visible.sort((a, b) => b.at - a.at);
    for (const { at, side, draw } of visible) {
      const { x, y, scale } = point(at, side);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.fillStyle = map === 'snow' ? '#527b9150' : '#34494e55';
      ctx.beginPath();
      ctx.ellipse(0, 0, 83, 11, 0, 0, 7);
      ctx.fill();
      draw(ctx, at, distance);
      ctx.restore();
    }
  }

  window.KartClassicScenery = { drawBackdrop, drawRoadside };
})();
