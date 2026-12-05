/* City scenery uses track distance for perspective placement and never adds collisions. */
(function () {
  'use strict';
  const lapLength = 1800;
  const skylineCache = new Map();
  const cities = {
    nyc: {
      bridge: [600, 960], haze: '#887385', far: '#605375', skyline: '#3b3655',
      light: '#ffd781', nightLight: '#bfe4f0', building: ['#83545b', '#54536f', '#496376'],
      signs: ['DELI', '42 ST', 'BROADWAY', 'SUBWAY'],
      steel: '#b3c9d3', stone: '#bd9c85', trim: '#523d49'
    },
    seoul: {
      bridge: [720, 1080], haze: '#6896a3', far: '#476c81', skyline: '#304d66',
      light: '#ffe4b5', nightLight: '#b5f5f1', building: ['#6c6579', '#496d81', '#698495'],
      signs: ['을지로', '서울숲', '한강공원', '광화문'],
      steel: '#9cd4df', stone: '#8aa6b4', trim: '#375871'
    },
    tokyo: {
      bridge: [580, 900], haze: '#a87c92', far: '#745d83', skyline: '#474566',
      light: '#ffc990', nightLight: '#fff0d2', building: ['#86536a', '#655581', '#4d6680'],
      signs: ['渋谷', '東京駅', 'お台場', '銀座'],
      steel: '#d5dae9', stone: '#a88b9d', trim: '#49304e'
    },
    neon: {
      bridge: [660, 900], haze: '#866692', far: '#554469', skyline: '#322c55',
      light: '#fd93de', nightLight: '#89f2f6', building: ['#635277', '#47436e', '#395878'],
      signs: ['ARCADE', 'METRO', 'MARKET', 'PIT STOP'],
      steel: '#8dadde', stone: '#8a77ae', trim: '#342e68'
    }
  };
  const position = at => ((at % lapLength) + lapLength) % lapLength;
  const isBridge = (map, at) => {
    const bridge = cities[map]?.bridge;
    const meter = position(at);
    return Boolean(bridge && meter >= bridge[0] && meter < bridge[1]);
  };

  function polygon(ctx, color, points) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
    ctx.closePath();
    ctx.fill();
  }

  function roof(ctx, width, y, color) {
    polygon(ctx, color, [[-width * .55, y], [-width * .34, y - 10], [-width * .23, y - 19],
      [width * .23, y - 19], [width * .34, y - 10], [width * .55, y]]);
  }

  function liberty(ctx) {
    ctx.fillStyle = '#a39189';
    ctx.fillRect(-30, -17, 60, 17);
    ctx.fillRect(-23, -43, 46, 26);
    ctx.fillStyle = '#c6b6a3';
    ctx.fillRect(-27, -44, 54, 5);
    polygon(ctx, '#4d9a8d', [[-22,-44], [22,-44], [13,-69], [14,-85], [8,-100], [-11,-102], [-17,-81], [-11,-67]]);
    polygon(ctx, '#80c1a6', [[-13,-45], [9,-45], [1,-77], [7,-97], [-10,-97], [-5,-78]]);
    polygon(ctx, '#76b49b', [[-10,-83], [-25,-111], [-26,-121], [-21,-122], [-17,-111], [-5,-98]]);
    ctx.fillStyle = '#477e72';
    ctx.fillRect(-26, -127, 9, 8);
    polygon(ctx, '#ffdd88', [[-29,-126], [-25,-137], [-21,-134], [-20,-142], [-15,-132], [-17,-126]]);
    polygon(ctx, '#356d65', [[7,-79], [24,-91], [27,-78], [12,-64]]);
    ctx.fillStyle = '#8dc7ac';
    ctx.fillRect(-4, -112, 13, 14);
    polygon(ctx, '#80c1a6', [[-10,-105], [-14,-114], [-7,-111], [-9,-120], [-3,-115], [1,-123],
      [4,-115], [10,-122], [10,-114], [18,-116], [12,-107]]);
  }

  function empire(ctx) {
    polygon(ctx, '#51495f', [[-34,0], [-34,-92], [-25,-92], [-25,-119], [-15,-119], [-15,-145],
      [-7,-145], [-7,-159], [7,-159], [7,-145], [15,-145], [15,-119], [25,-119], [25,-92], [34,-92], [34,0]]);
    ctx.fillStyle = '#f4cc9e';
    ctx.fillRect(-1.6,-190,3.2,33);
    ctx.fillRect(-7,-158,14,4);
    for (let y = -139; y < -4; y += 12) {
      for (let x = -12; x <= 12; x += 12) ctx.fillRect(x - 1.3,y,2.6,5);
    }
  }

  function nTower(ctx) {
    polygon(ctx, '#47687c', [[-77,0], [-58,-14], [-28,-23], [3,-27], [30,-19], [58,-13], [80,0]]);
    ctx.fillStyle = '#f2e9dc';
    ctx.fillRect(-5, -109, 10, 87);
    ctx.fillRect(-2,-150,4,39);
    ctx.fillStyle = '#ed8f86';
    for (let y = -149; y < -111; y += 9) ctx.fillRect(-2,y,4,5);
    polygon(ctx, '#d2ded7', [[-20,-113], [20,-113], [15,-96], [-15,-96]]);
    ctx.fillStyle = '#52768b';
    ctx.fillRect(-19,-111,38,6);
    ctx.fillStyle = '#b8f4e7';
    for (let x = -14; x <= 14; x += 7) ctx.fillRect(x,-110,4,4);
  }

  function lotte(ctx) {
    polygon(ctx, '#6c9eaa', [[-29,0], [-22,-116], [-15,-159], [-7,-178], [1,-170], [8,-157], [18,-116], [30,0]]);
    polygon(ctx, '#b1dbe0', [[0,-171], [8,-158], [18,-116], [29,0], [6,0]]);
    ctx.strokeStyle = '#4f7893';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0,-172); ctx.lineTo(6,0); ctx.stroke();
    ctx.fillStyle = '#d9f3ed';
    for (let y = -143; y < -8; y += 13) ctx.fillRect(2,y,5,2);
  }

  function tokyoTower(ctx) {
    polygon(ctx, '#bd5d51', [[-29,0],[-11,-90],[-4,-150],[4,-150],[11,-90],[29,0]]);
    ctx.fillStyle = '#ffe4bd';
    ctx.fillRect(-2,-173,4,24);
    ctx.fillRect(-18,-94,36,9);
    ctx.fillRect(-11,-127,22,6);
    ctx.strokeStyle = '#ffe4bd';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let y = -77; y < -8; y += 13) {
      const spread = 12 + (y + 77) * .2;
      ctx.moveTo(-spread,y); ctx.lineTo(spread,y);
      ctx.moveTo(-spread,y); ctx.lineTo(spread+2,y+13);
      ctx.moveTo(spread,y); ctx.lineTo(-spread-2,y+13);
    }
    ctx.stroke();
  }

  function skytree(ctx) {
    polygon(ctx, '#bfc8da', [[-18,0],[-7,-145],[-3,-176],[3,-176],[7,-145],[18,0]]);
    ctx.fillStyle = '#f6e5dd';
    ctx.fillRect(-1,-190,2,17);
    ctx.fillRect(-13,-141,26,6);
    ctx.fillRect(-16,-108,32,9);
    ctx.strokeStyle = '#8197bb';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0,-175); ctx.lineTo(0,0);
    for (let y=-98; y<0; y+=12) { ctx.moveTo(-8,y); ctx.lineTo(8,y+12); }
    ctx.stroke();
  }

  const skylineLandmarks = {
    nyc: [[liberty,.21,.95], [empire,.73,1]],
    seoul: [[nTower,.27,1.04], [lotte,.76,.99]],
    tokyo: [[tokyoTower,.23,1], [skytree,.75,1.03]]
  };

  function paintSkyline(ctx, map, width, horizon, bridgeView) {
    const city = cities[map];
    if (map === 'seoul') {
      polygon(ctx, '#608e9b', [[-12,horizon], [width*.12,horizon*.86], [width*.29,horizon*.55],
        [width*.38,horizon*.66], [width*.49,horizon*.79], [width*.66,horizon*.57], [width*.83,horizon*.73],
        [width+12,horizon*.54], [width+12,horizon]]);
    }
    for (let layer = 0; layer < 2; layer++) {
      const spacing = width / (layer ? 23 : 29);
      const base = horizon - (bridgeView ? horizon*.065 : 0);
      ctx.fillStyle = layer ? city.skyline : city.far;
      for (let i = -2; i < (layer ? 26 : 32); i++) {
        const varied = ((i * i * 31 + i * 17 + layer * 13) % 19 + 19) % 19;
        const height = horizon * (.13 + varied * (layer ? .017 : .013));
        const x = i*spacing;
        const w = spacing * (.68 + varied%4*.12);
        ctx.fillRect(x,base-height,w,height);
        if (varied % 4 === 0) ctx.fillRect(x+w*.22,base-height-4,w*.45,4);
      }
    }
    if (bridgeView) {
      ctx.fillStyle = city.haze;
      ctx.fillRect(0,horizon*.938,width,horizon*.062);
    }
    const unit = horizon / 245;
    for (const [draw, x, size] of skylineLandmarks[map] || []) {
      ctx.save();
      ctx.translate(width*x,horizon*(bridgeView ? .94 : .99));
      ctx.scale(unit*size,unit*size);
      draw(ctx);
      ctx.restore();
    }
  }

  function drawBackdrop(ctx, {map, width, horizon, distance, lane = 0}) {
    if (!cities[map] || horizon < 1) return;
    const bridgeView = isBridge(map,distance + 80);
    if (typeof document === 'undefined') {
      paintSkyline(ctx,map,width,horizon,bridgeView);
      return;
    }
    // Rasterize the stationary silhouettes once. The camera only samples a moving crop.
    const cacheKey = map + ':' + bridgeView;
    let skyline = skylineCache.get(cacheKey);
    if (!skyline) {
      skyline = document.createElement('canvas');
      skyline.width = 1088;
      skyline.height = 245;
      const layer = skyline.getContext('2d');
      layer.translate(64,0);
      paintSkyline(layer,map,960,245,bridgeView);
      skylineCache.set(cacheKey,skyline);
    }
    const drift = Math.sin(distance / 148) * 24 - lane * 27;
    ctx.drawImage(skyline,64-drift,0,960,245,0,0,width,horizon);
  }

  function sign(ctx, label, city, y, w) {
    ctx.fillStyle = city.trim;
    ctx.fillRect(-w/2-3,y-3,w+6,25);
    ctx.fillStyle = city.light;
    ctx.fillRect(-w/2,y,w,19);
    ctx.fillStyle = '#181d35';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label,0,y+10,w-6);
  }

  function storefront(ctx, city, label, index) {
    ctx.fillStyle = city.trim;
    ctx.fillRect(-52,-89,104,89);
    ctx.fillStyle = city.building[index % 3];
    ctx.fillRect(-48,-89,96,85);
    ctx.fillStyle = '#c0bac1';
    ctx.fillRect(-54,-92,108,4);
    ctx.fillStyle = '#f5bc8a';
    ctx.fillRect(-41,-34,30,26);
    ctx.fillRect(11,-34,30,26);
    ctx.fillStyle = '#282841';
    ctx.fillRect(-8,-34,16,34);
    for (let x = -43; x < 45; x += 12) {
      ctx.fillStyle = (x + 43) % 24 ? city.nightLight : city.trim;
      ctx.fillRect(x,-43,11,8);
    }
    sign(ctx,label,city,-70,88);
  }

  function tower(ctx, city, index) {
    const width = [73,111,88,119][index % 4];
    const height = [110,176,138,212][(index + 1) % 4];
    const color = city.building[index % 3];
    ctx.fillStyle = city.trim;
    ctx.fillRect(-width/2,-height,width,height);
    ctx.fillStyle = color;
    ctx.fillRect(-width/2+6,-height+2,width*.72,height-2);
    if (index % 3 === 0) ctx.fillRect(-width*.33,-height-21,width*.62,21);
    else if (index % 3 === 1) polygon(ctx,color,[[-width*.48,-height],[width*.5,-height],[width*.31,-height-22],[-width*.18,-height-22]]);
    for (let y = -height + 16; y < -16; y += 23) {
      for (let x = -width/2 + 16; x < width/2 - 9; x += 18) {
        ctx.fillStyle = (index+Math.floor(y/23)+x) % 5 < -1 ? city.light : city.nightLight;
        ctx.fillRect(x,y,index % 3 === 0 ? 9 : 5,9);
      }
    }
  }

  function pavilion(ctx) {
    ctx.fillStyle = '#ddd1b4';
    ctx.fillRect(-59,-9,118,9);
    ctx.fillRect(-47,-60,94,51);
    ctx.fillStyle = '#984c4f';
    for (let x = -43; x <= 43; x += 21) ctx.fillRect(x-2,-61,7,53);
    roof(ctx,119,-62,'#315b60');
    ctx.fillStyle = '#6f988c';
    ctx.fillRect(-34,-95,68,15);
    roof(ctx,90,-95,'#294b56');
  }

  function bridgePier(ctx, map, city, direction) {
    if (map === 'nyc') {
      ctx.fillStyle = city.stone;
      for (const x of [-31,14]) {
        ctx.fillRect(x,-172,17,172);
        ctx.fillRect(x-3,-176,23,13);
      }
      polygon(ctx,city.stone,[[-27,-112],[0,-155],[27,-112],[21,-104],[0,-138],[-21,-104]]);
      ctx.fillStyle = '#e2c6a9';
      ctx.fillRect(-36,-160,72,4);
      ctx.fillRect(-34,-57,68,4);
    } else {
      ctx.strokeStyle = city.steel;
      ctx.lineWidth = map === 'seoul' ? 12 : 8;
      ctx.beginPath();
      ctx.moveTo(-32,0); ctx.quadraticCurveTo(-32,-125,0,-139);
      ctx.quadraticCurveTo(32,-125,32,0); ctx.stroke();
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-27,-39); ctx.lineTo(27,-39);
      ctx.moveTo(-23,-79); ctx.lineTo(23,-79);
      ctx.moveTo(0,0); ctx.lineTo(0,-130); ctx.stroke();
    }
    ctx.fillStyle = city.light;
    ctx.fillRect(direction * 23 - 3,-58,6,9);
  }

  function bridgePost(ctx, city, side) {
    ctx.fillStyle = city.steel;
    ctx.fillRect(-3,-72,6,72);
    ctx.fillRect(side > 0 ? -15 : 0,-72,15,4);
    ctx.fillStyle = city.light;
    ctx.fillRect(side > 0 ? -16 : 10,-69,7,4);
  }

  function riversidePaths(ctx, map, city, point, distance, viewDepth, width) {
    const first = Math.floor((distance + viewDepth) / 12) * 12;
    for (const side of [-1, 1]) {
      ctx.strokeStyle = city.steel;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let at = first; at >= distance; at -= 12) {
        if (!isBridge(map,at) || !isBridge(map,at-12)) continue;
        const far = point(at,side*1.41), near = point(at-12,side*1.41);
        if (Math.max(far.x,near.x) < -3 || Math.min(far.x,near.x) > width+3) continue;
        const angle = (position(at)-city.bridge[0])/(city.bridge[1]-city.bridge[0])*Math.PI*2;
        const cableHeight = map === 'seoul' ? 52+Math.abs(Math.sin(angle))*49 : 35+Math.abs(Math.cos(angle))*73;
        ctx.moveTo(far.x,far.y - 27*far.scale); ctx.lineTo(near.x,near.y - 27*near.scale);
        ctx.moveTo(far.x,far.y - cableHeight*far.scale);
        ctx.lineTo(near.x,near.y - cableHeight*near.scale);
        ctx.lineTo(near.x,near.y - 27*near.scale);
      }
      ctx.stroke();
    }
  }

  function bridgeGates(ctx, map, point, distance, viewDepth) {
    const meters = map === 'nyc' ? [690, 810, 930] : map === 'tokyo' ? [660, 810] : [795, 915, 1035];
    const lap = Math.floor(distance / lapLength) * lapLength;
    for (let i = meters.length - 1; i >= 0; i--) {
      let at = lap + meters[i];
      if (at < distance + 20) at += lapLength;
      if (at > distance + viewDepth) continue;
      const left = point(at, -1.19);
      const right = point(at, 1.19);
      const scale = left.scale;
      const center = (left.x + right.x) / 2;
      const base = (left.y + right.y) / 2;
      const roof = base - 374 * scale;
      const shoulder = base - 192 * scale;
      const stone = map === 'nyc';
      ctx.lineWidth = Math.max(2, scale * (stone ? 29 : 14));
      ctx.strokeStyle = stone ? '#bba089' : map === 'tokyo' ? '#b8bccc' : '#5ba5b9';
      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(left.x, shoulder);
      if (stone) {
        ctx.quadraticCurveTo(left.x, roof + 66 * scale, center, roof);
        ctx.quadraticCurveTo(right.x, roof + 66 * scale, right.x, shoulder);
      } else if (map === 'tokyo') {
        ctx.lineTo(left.x, roof);
        ctx.lineTo(right.x, roof);
        ctx.lineTo(right.x, shoulder);
      } else {
        ctx.bezierCurveTo(left.x, roof - 54 * scale, right.x, roof - 54 * scale, right.x, shoulder);
      }
      ctx.lineTo(right.x, right.y);
      ctx.stroke();
      ctx.lineWidth = Math.max(1, scale * 5);
      ctx.strokeStyle = stone ? '#ebc7a1' : '#abe2e8';
      ctx.stroke();
      ctx.fillStyle = '#fff1c6';
      for (const edge of [left, right]) ctx.fillRect(edge.x - 6 * scale, shoulder - 7 * scale, 12 * scale, 14 * scale);
    }
  }

  function drawRoadside(ctx, {map, point, distance, viewDepth, width, height}) {
    const city = cities[map];
    if (!city) return;
    if (isBridge(map,distance) || isBridge(map,distance + viewDepth) ||
        isBridge(map,distance + viewDepth/2)) {
      riversidePaths(ctx,map,city,point,distance,viewDepth,width);
      if (map !== 'neon') bridgeGates(ctx,map,point,distance,viewDepth);
    }
    for (let at = Math.floor((distance+viewDepth)/30)*30; at >= distance-4; at -= 30) {
      const meter = position(at);
      const bridge = isBridge(map,at);
      for (const side of [-1,1]) {
        const index = meter/30 + (side > 0 ? 3 : 0);
        const station = !bridge && index % 5 === 0;
        const landmark = map === 'seoul' && meter === 1320 && side > 0;
        const pier = bridge && meter % 120 === 0;
        const p = point(at,side*(bridge ? 1.48 : station ? 1.42 : 1.61));
        const extent = 65*p.scale;
        if (p.x + extent < 0 || p.x - extent > width || p.y - 236*p.scale > height) continue;
        ctx.save();
        ctx.translate(p.x,p.y);
        ctx.scale(p.scale,p.scale);
        if (pier) bridgePier(ctx,map,city,side);
        else if (bridge) bridgePost(ctx,city,side);
        else if (landmark) pavilion(ctx);
        else if (station) storefront(ctx,city,city.signs[Math.floor(index / 5) % city.signs.length],index);
        else tower(ctx,city,index);
        ctx.restore();
      }
    }
  }

  window.KartCityScenery = {drawBackdrop, drawRoadside, isBridge};
})();
