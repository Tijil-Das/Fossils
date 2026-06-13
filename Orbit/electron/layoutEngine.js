function flattenTree(node) {
  let list = [node];
  if (node.children) {
    node.children.forEach(c => list.push(...flattenTree(c)));
  }
  return list;
}

// ─────────────────────────────────────────────────────────────────────────────
//  MULTI-LEVEL RADIAL CLUSTER LAYOUT (Force-directed / Starburst style)
//
//  Matches the "starburst cluster" look:
//    • Root at canvas centre
//    • Level-1 branches: evenly spaced on a large ring of radius R1
//    • Level-2 children: fanned around their level-1 parent in a wide arc
//    • Level-3+: recursively fanned, progressively smaller radii
// ─────────────────────────────────────────────────────────────────────────────
function layoutRadial(rootNode, canvas) {
  const cx = (canvas.width  > 50 ? canvas.width  : 1600) / 2;
  const cy = (canvas.height > 50 ? canvas.height : 1200) / 2;

  rootNode.absX = cx;
  rootNode.absY = cy;

  const level1 = rootNode.children || [];
  const n1     = level1.length;
  if (!n1) return;

  // ─── Radii per depth level ───────────────────────────────────────────────
  const R2 = 300; // Radius from L1 parent to L2 children
  const R3 = 180;
  const R4 = 100;
  const R5 = 60;

  // Calculate R1 base
  const CLUSTER_REACH = R2 + R3 + 120; // Approx max radius of a cluster
  const sinHalf = n1 === 1 ? 1 : Math.sin(Math.PI / n1);
  const R1 = Math.max(380, Math.ceil((CLUSTER_REACH / sinHalf) * 0.8));

  function getRadius(depth) {
    const table = [0, R1, R2, R3, R4, R5];
    return table[Math.min(depth, table.length - 1)];
  }

  // ─── Max angular spread per depth ────────────────────────────────────────
  const MAX_SPREAD = [
    0,
    2 * Math.PI,                // level-1: full 360 circle
    Math.PI * 1.66,             // level-2: 300 degrees
    Math.PI * 1.4,              // level-3: 250 degrees
    Math.PI * 1.0,              // level-4: 180 degrees
    Math.PI * 0.8               // level-5+
  ];

  function getSubtreeSize(node) {
    if (!node.children || !node.children.length) return 1;
    return 1 + node.children.reduce((acc, child) => acc + getSubtreeSize(child), 0);
  }

  // ─── Fan children outward from their parent ───────────────────────────────
  function fan(parent, outDir, depth) {
    const kids = parent.children || [];
    const n    = kids.length;
    if (!n) return;

    const r       = getRadius(depth);
    const maxSprd = MAX_SPREAD[Math.min(depth, MAX_SPREAD.length - 1)];

    const spread   = n === 1 ? 0 : Math.min(maxSprd, (n - 1) * (Math.PI / 3));
    const aStart   = outDir - spread / 2;

    kids.forEach((kid, i) => {
      const angle = n === 1 ? outDir : aStart + spread * i / (n - 1);
      // Sub-clusters keep standard parent-to-child radii (r) to prevent parent/child collision
      kid.absX    = parent.absX + r * Math.cos(angle);
      kid.absY    = parent.absY + r * Math.sin(angle);
      fan(kid, angle, depth + 1);
    });
  }

  // ─── Level-1: place on full circle, starting from top (−π/2) ─────────────
  level1.forEach((child, i) => {
    const angle  = (2 * Math.PI * i / n1) - Math.PI / 2;
    // Alternate branch distance at Level 1, scaling with subtree cluster size to accommodate them
    const factor = (n1 > 1 && i % 2 === 1) ? 1.0 : 0.55;
    const clusterSize = getSubtreeSize(child);
    const sizeScale = 1.0 + Math.max(0, clusterSize - 1) * 0.04;
    const currentR1 = R1 * factor * sizeScale;
    child.absX   = cx + currentR1 * Math.cos(angle);
    child.absY   = cy + currentR1 * Math.sin(angle);
    fan(child, angle, 2);   // children are at depth 2
  });

  // ─── Overlap Resolution Pass (Hard limit to prevent overlaps) ─────────────
  const allNodes = flattenTree(rootNode);
  const NODE_W = 210; // Realistic dimensions to handle wrapped multi-line text boxes
  const NODE_H = 70;
  const GAP_X = 25;
  const GAP_Y = 18;

  for (let iter = 0; iter < 50; iter++) {
    let moved = false;
    for (let i = 0; i < allNodes.length; i++) {
      const n1 = allNodes[i];
      const w1 = n1.parentId ? NODE_W : 240;
      const h1 = n1.parentId ? NODE_H : 80;
      for (let j = i + 1; j < allNodes.length; j++) {
        const n2 = allNodes[j];
        const w2 = n2.parentId ? NODE_W : 240;
        const h2 = n2.parentId ? NODE_H : 80;

        const dx = n2.absX - n1.absX;
        const dy = n2.absY - n1.absY;
        const minDistX = (w1 + w2) / 2 + GAP_X;
        const minDistY = (h1 + h2) / 2 + GAP_Y;

        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);

        if (absDx < minDistX && absDy < minDistY) {
          const overlapX = minDistX - absDx;
          const overlapY = minDistY - absDy;

          // Push along the axis of least overlap
          let pushX = 0;
          let pushY = 0;
          if (overlapX < overlapY) {
            pushX = (dx === 0 ? 1 : Math.sign(dx)) * overlapX * 0.5;
          } else {
            pushY = (dy === 0 ? 1 : Math.sign(dy)) * overlapY * 0.5;
          }

          if (!n1.parentId) {
            n2.absX += pushX * 2;
            n2.absY += pushY * 2;
          } else if (!n2.parentId) {
            n1.absX -= pushX * 2;
            n1.absY -= pushY * 2;
          } else {
            n1.absX -= pushX;
            n1.absY -= pushY;
            n2.absX += pushX;
            n2.absY += pushY;
          }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  HORIZONTAL TREE LAYOUT  (left → right, for large or user-chosen layouts)
// ─────────────────────────────────────────────────────────────────────────────
function layoutTree(rootNode, canvas) {
  const LEVEL_X = [80, 360, 660, 940, 1200, 1460, 1720];
  const NODE_H  = 60;
  const V_GAP   = 30;

  function countLeaves(node) {
    if (!node.children || !node.children.length) { node._leaves = 1; }
    else { node._leaves = node.children.reduce((s, c) => s + countLeaves(c), 0); }
    return node._leaves;
  }

  let leafIdx = 0;
  function assignY(node) {
    if (!node.children || !node.children.length) {
      node._topY = leafIdx * (NODE_H + V_GAP);
      node._botY = node._topY + NODE_H;
      leafIdx++;
    } else {
      node.children.forEach(c => assignY(c));
      node._topY = node.children[0]._topY;
      node._botY = node.children[node.children.length - 1]._botY;
    }
    node._centerY = (node._topY + node._botY) / 2;
  }

  function assignX(node, depth) {
    node.absX = LEVEL_X[Math.min(depth, LEVEL_X.length - 1)];
    node.absY = node._centerY;
    (node.children || []).forEach(c => assignX(c, depth + 1));
  }

  countLeaves(rootNode);
  assignY(rootNode);
  assignX(rootNode, 0);

  // Centre vertically
  const all  = flattenTree(rootNode);
  const minY = Math.min(...all.map(n => n.absY));
  const maxY = Math.max(...all.map(n => n.absY));
  const off  = ((canvas.height > 50 ? canvas.height : 800) / 2) - (minY + maxY) / 2;
  all.forEach(n => n.absY += off);
}

// ─────────────────────────────────────────────────────────────────────────────
const LayoutEngine = {
  radial:            layoutRadial,
  'tree-horizontal': layoutTree,
  tree:              layoutTree,
  fishbone:          layoutTree,
  quadrant:          layoutTree
};