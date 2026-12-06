function flattenTree(node) {
  let list = [node];
  if (node.children) {
    node.children.forEach(c => list.push(...flattenTree(c)));
  }
  return list;
}

function getCircleDiameter(text, is3x) {
  const charWidth = 7.2 * (is3x ? 3 : 1);
  const lineHeight = 19 * (is3x ? 3 : 1);
  const baseWidth = 140 * (is3x ? 3 : 1);
  
  const charsPerLine = Math.floor(baseWidth / charWidth);
  let numLines = Math.max(1, Math.ceil(text.length / charsPerLine));
  const newlines = (text.match(/\n/g) || []).length;
  numLines += newlines;
  
  let textHeight = numLines * lineHeight + (20 * (is3x ? 3 : 1));
  
  if (text.includes('$$')) {
    const blockCount = (text.match(/\$\$/g) || []).length / 2;
    textHeight += blockCount * 65 * (is3x ? 3 : 1);
  } else if (text.includes('$')) {
    textHeight += 25 * (is3x ? 3 : 1);
  }
  
  const d = Math.sqrt(baseWidth * baseWidth + textHeight * textHeight) + (45 * (is3x ? 3 : 1));
  return Math.ceil(d);
}

function getNodeDimensions(node) {
  const isRoot = !node.parentId;
  const is3xRoot = isRoot && node.style?.is3xRoot;
  const shape = node.style?.shape || (isRoot ? 'circle' : 'rounded');
  const text = node.text || '';

  // If text is exactly 'Node', use the least possible size to cover it
  if (text === 'Node') {
    if (shape === 'circle') {
      return { w: 70, h: 70 };
    }
    if (shape === 'pill') {
      return { w: 80, h: 36 };
    }
    if (shape === 'hexagon') {
      return { w: 90, h: 50 };
    }
    if (shape === 'diamond') {
      return { w: 80, h: 80 };
    }
    // rounded, rectangle, etc.
    return { w: 80, h: 36 };
  }

  if (shape === 'circle') {
    const d = getCircleDiameter(text, is3xRoot);
    return { w: d, h: d };
  }

  if (shape === 'pill') {
    let w = 210;
    if (text.includes('$$')) {
      w = 340;
    }
    const contentWidth = w - 48; // pill has larger padding (24px each side)
    const charWidth = 7.2;
    const charsPerLine = Math.max(10, Math.floor(contentWidth / charWidth));
    let numLines = Math.max(1, Math.ceil(text.length / charsPerLine));
    const newlines = (text.match(/\n/g) || []).length;
    numLines += newlines;
    
    let height = numLines * 19 + 20;
    if (text.includes('$$')) {
      const blockCount = (text.match(/\$\$/g) || []).length / 2;
      height += blockCount * 65;
    } else if (text.includes('$')) {
      height += 25;
    }
    
    let finalH = Math.max(50, height + 25);
    // Ensure width is at least 1.6 times the height to maintain horizontal pill aspect ratio
    if (w < finalH * 1.6) {
      w = Math.ceil(finalH * 1.6);
      const newContentWidth = w - 48;
      const newCharsPerLine = Math.max(10, Math.floor(newContentWidth / charWidth));
      let newNumLines = Math.max(1, Math.ceil(text.length / newCharsPerLine));
      newNumLines += newlines;
      let newHeight = newNumLines * 19 + 20;
      if (text.includes('$$')) {
        const blockCount = (text.match(/\$\$/g) || []).length / 2;
        newHeight += blockCount * 65;
      } else if (text.includes('$')) {
        newHeight += 25;
      }
      finalH = Math.max(50, newHeight + 25);
    }
    return { w: w, h: finalH };
  }

  let w = 210;
  if (text.includes('$$')) {
    w = 340; // Expand width to hold equations horizontally
  }
  
  const contentWidth = w - 28;
  const charWidth = 7.2;
  const charsPerLine = Math.floor(contentWidth / charWidth);
  let numLines = Math.max(1, Math.ceil(text.length / charsPerLine));
  
  const newlines = (text.match(/\n/g) || []).length;
  numLines += newlines;
  
  let height = numLines * 19 + 20;
  
  if (text.includes('$$')) {
    const blockCount = (text.match(/\$\$/g) || []).length / 2;
    height += blockCount * 65;
  } else if (text.includes('$')) {
    height += 25;
  }
  
  return {
    w: w,
    h: Math.max(70, height + 25)
  };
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
  const GAP_X = 25;
  const GAP_Y = 18;

  for (let iter = 0; iter < 50; iter++) {
    let moved = false;
    for (let i = 0; i < allNodes.length; i++) {
      const n1 = allNodes[i];
      const dim1 = getNodeDimensions(n1);
      const w1 = dim1.w;
      const h1 = dim1.h;
      for (let j = i + 1; j < allNodes.length; j++) {
        const n2 = allNodes[j];
        const dim2 = getNodeDimensions(n2);
        const w2 = dim2.w;
        const h2 = dim2.h;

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
//  TOP-DOWN TREE LAYOUT  (hierarchical, force-directed)
// ─────────────────────────────────────────────────────────────────────────────
function layoutTree(rootNode, canvas) {
  const cx = (canvas.width > 50 ? canvas.width : 1600) / 2; // Root at top-center
  const cy = 150; // Near the top edge

  rootNode.absX = cx;
  rootNode.absY = cy;

  const level1 = rootNode.children || [];
  const n1     = level1.length;
  if (!n1) return;

  const R2 = 300; 
  const R3 = 180;
  const R4 = 100;
  const R5 = 60;

  const CLUSTER_REACH = R2 + R3 + 120;
  const sinHalf = n1 === 1 ? 1 : Math.sin((Math.PI * 0.8) / n1);
  const R1 = Math.max(380, Math.ceil((CLUSTER_REACH / sinHalf) * 0.6));

  function getRadius(depth) {
    const table = [0, R1, R2, R3, R4, R5];
    return table[Math.min(depth, table.length - 1)];
  }

  const MAX_SPREAD = [
    0,
    Math.PI * 0.8,              // level-1: 144 degrees fanning
    Math.PI * 0.7,              // level-2
    Math.PI * 0.6,              // level-3
    Math.PI * 0.5,              // level-4
    Math.PI * 0.4               // level-5+
  ];

  function getSubtreeSize(node) {
    if (!node.children || !node.children.length) return 1;
    return 1 + node.children.reduce((acc, child) => acc + getSubtreeSize(child), 0);
  }

  function fan(parent, outDir, depth) {
    const kids = parent.children || [];
    const n    = kids.length;
    if (!n) return;
    const r       = getRadius(depth);
    const maxSprd = MAX_SPREAD[Math.min(depth, MAX_SPREAD.length - 1)];
    const spread   = n === 1 ? 0 : Math.min(maxSprd, (n - 1) * (Math.PI / 6));
    const aStart   = outDir - spread / 2;
    kids.forEach((kid, i) => {
      const angle = n === 1 ? outDir : aStart + spread * i / (n - 1);
      kid.absX    = parent.absX + r * Math.cos(angle);
      kid.absY    = parent.absY + r * Math.sin(angle);
      fan(kid, angle, depth + 1);
    });
  }

  const horizontalSpacing = 280; // Horizontal spacing between Level 1 subtrees
  const startX = cx - ((n1 - 1) * horizontalSpacing) / 2;

  level1.forEach((child, i) => {
    const factor = (n1 > 1 && i % 2 === 1) ? 1.0 : 0.65;
    const clusterSize = getSubtreeSize(child);
    const sizeScale = 1.0 + Math.max(0, clusterSize - 1) * 0.03;
    
    child.absX   = startX + i * horizontalSpacing;
    child.absY   = cy + R1 * factor * sizeScale;
    fan(child, Math.PI / 2, 2);
  });

  const allNodes = flattenTree(rootNode);
  const GAP_X = 25;
  const GAP_Y = 18;

  for (let iter = 0; iter < 50; iter++) {
    let moved = false;
    for (let i = 0; i < allNodes.length; i++) {
      const n1 = allNodes[i];
      const dim1 = getNodeDimensions(n1);
      const w1 = dim1.w;
      const h1 = dim1.h;
      for (let j = i + 1; j < allNodes.length; j++) {
        const n2 = allNodes[j];
        const dim2 = getNodeDimensions(n2);
        const w2 = dim2.w;
        const h2 = dim2.h;
        const dx = n2.absX - n1.absX;
        const dy = n2.absY - n1.absY;
        const minDistX = (w1 + w2) / 2 + GAP_X;
        const minDistY = (h1 + h2) / 2 + GAP_Y;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);

        if (absDx < minDistX && absDy < minDistY) {
          const overlapX = minDistX - absDx;
          const overlapY = minDistY - absDy;
          let pushX = 0, pushY = 0;
          if (overlapX < overlapY) {
            pushX = (dx === 0 ? 1 : Math.sign(dx)) * overlapX * 0.5;
          } else {
            pushY = (dy === 0 ? 1 : Math.sign(dy)) * overlapY * 0.5;
          }

          if (!n1.parentId) {
            n2.absX += pushX * 2; n2.absY += pushY * 2;
          } else if (!n2.parentId) {
            n1.absX -= pushX * 2; n1.absY -= pushY * 2;
          } else {
            n1.absX -= pushX; n1.absY -= pushY;
            n2.absX += pushX; n2.absY += pushY;
          }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
const LayoutEngine = {
  radial: layoutRadial,
  tree:   layoutTree
};