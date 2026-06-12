function countDescendants(node) {
  if (!node.children || !node.children.length) return 0;
  return node.children.length + node.children.reduce((acc, c) => acc + countDescendants(c), 0);
}

function flattenTree(node) {
  let list = [node];
  if (node.children) {
    node.children.forEach(c => list.push(...flattenTree(c)));
  }
  return list;
}

const LayoutEngine = {

  // ── ALGORITHM 1: RADIAL ──────────────────────────────────
  radial(tree, canvas) {
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    tree.absX = cx;
    tree.absY = cy;

    const NODE_W = 190;
    const NODE_H = 56;

    const radii = LayoutEngine.computeRadii(tree);
    const LEVEL_RADII = [0, radii.level1, radii.level2, radii.level3, radii.level4, radii.level4 + 200];

    function assignRadial(node, depth, angleStart, angleEnd) {
      const children = node.children;
      if (!children.length) return;

      const weights = children.map(c => Math.max(1, countDescendants(c)));
      const totalWeight = weights.reduce((a, b) => a + b, 0);

      let angle = angleStart;
      children.forEach((child, i) => {
        const slice = (angleEnd - angleStart) * (weights[i] / totalWeight);
        const midAngle = angle + slice / 2;
        const r = LEVEL_RADII[Math.min(depth, LEVEL_RADII.length - 1)];

        child.absX = cx + Math.cos(midAngle) * r;
        child.absY = cy + Math.sin(midAngle) * r;
        child._angle = midAngle;

        const arcSpread = Math.min(slice * 0.85, Math.PI * 0.7);
        assignRadial(child, depth + 1, midAngle - arcSpread/2, midAngle + arcSpread/2);

        angle += slice;
      });
    }

    assignRadial(tree, 1, -Math.PI, Math.PI);
    LayoutEngine.resolveCollisionsSubtreeAware(tree, NODE_W, NODE_H);
    LayoutEngine.centerInCanvas(tree, canvas);
  },

  // ── ALGORITHM 2: TREE (left-to-right) ───────────────────
  tree(tree, canvas) {
    LayoutEngine.treeLayoutLargeMap(tree, canvas);
    LayoutEngine.resolveCollisionsSubtreeAware(tree, 190, 56);
  },

  treeLayoutLargeMap(tree, canvas) {
    const NODE_W = 185;
    const NODE_H = 52;
    const H_GAP = 80;
    const V_GAP = 22;
    const LEVEL_WIDTH = NODE_W + H_GAP;

    const LANE_PADDING = 60; 

    let currentY = 80; 

    tree.absX = canvas.width * 0.06;
    tree.absY = canvas.height / 2;

    tree.children.forEach(branch => {
      let leafY = 0;
      let leafCount = 0;

      function assignPositions(node, depth, parentY) {
        node.absX = tree.absX + depth * LEVEL_WIDTH;
        if (!node.children.length) {
          node.absY = currentY + leafY;
          leafY += NODE_H + V_GAP;
          leafCount++;
        } else {
          node.children.forEach(c => assignPositions(c, depth + 1, 0));
          const first = node.children[0];
          const last = node.children[node.children.length - 1];
          node.absY = (first.absY + last.absY) / 2;
        }
      }

      assignPositions(branch, 1, currentY);

      const subtreeNodes = flattenTree(branch);
      const subtreeMaxY = Math.max(...subtreeNodes.map(n => n.absY));
      currentY = subtreeMaxY + LANE_PADDING;
    });

    if (tree.children.length > 0) {
      const firstBranch = tree.children[0];
      const lastBranch = tree.children[tree.children.length - 1];
      tree.absY = (firstBranch.absY + lastBranch.absY) / 2;
    }

    const totalHeight = currentY;
    if (totalHeight > canvas.height * 1.8) {
      LayoutEngine.redistributeIntoColumns(tree, canvas, totalHeight);
    }
  },

  redistributeIntoColumns(tree, canvas, totalHeight) {
    const targetHeight = canvas.height * 1.4;
    const columns = Math.ceil(totalHeight / targetHeight);
    const branchesPerCol = Math.ceil(tree.children.length / columns);
    const colWidth = canvas.width * 0.85 / columns;

    tree.children.forEach((branch, i) => {
      const col = Math.floor(i / branchesPerCol);
      const colOffsetX = col * colWidth;
      flattenTree(branch).forEach(n => n.absX += colOffsetX);
    });

    tree.absX = canvas.width * 0.04;
    tree.absY = canvas.height / 2;
  },

  // ── ALGORITHM 3: FISHBONE ────────────────────────────────
  fishbone(tree, canvas) {
    const cx = canvas.width * 0.5;
    const cy = canvas.height * 0.5;
    const spineLength = canvas.width * 0.7;
    const BRANCH_LEN = 160;

    tree.absX = cx + spineLength / 2;
    tree.absY = cy;

    const branches = tree.children;
    const spineStep = spineLength / (branches.length + 1);

    branches.forEach((branch, i) => {
      const spineX = (cx - spineLength/2) + spineStep * (branches.length - i);
      const above = i % 2 === 0;
      branch.absX = spineX;
      branch.absY = cy + (above ? -BRANCH_LEN : BRANCH_LEN);

      branch.children.forEach((sub, j) => {
        sub.absX = spineX - 20 + j * 110;
        sub.absY = branch.absY + (above ? -80 : 80);
      });
    });
    LayoutEngine.resolveCollisionsSubtreeAware(tree, 190, 56);
  },

  // ── ALGORITHM 4: QUADRANT ────────────────────────────────
  quadrant(tree, canvas) {
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const NODE_W = 190;
    const NODE_H = 56;
    tree.absX = cx;
    tree.absY = cy;

    const quadrants = [
      { dx: -1, dy: -1 }, 
      { dx:  1, dy: -1 }, 
      { dx: -1, dy:  1 }, 
      { dx:  1, dy:  1 }, 
    ];

    tree.children.slice(0, 4).forEach((branch, i) => {
      const q = quadrants[i];
      branch.absX = cx + q.dx * 280;
      branch.absY = cy + q.dy * 200;

      branch.children.forEach((child, j) => {
        const col = j % 2;
        const row = Math.floor(j / 2);
        child.absX = branch.absX + q.dx * (120 + col * (NODE_W + 20));
        child.absY = branch.absY + q.dy * (80 + row * (NODE_H + 16));
      });
    });
    LayoutEngine.resolveCollisionsSubtreeAware(tree, NODE_W, NODE_H);
  },

  computeRadii(tree) {
    const level1Count = tree.children.length;
    const avgSubtreeSize = flattenTree(tree).length / Math.max(level1Count, 1);

    const arcPerBranch = Math.sqrt(avgSubtreeSize) * 140;
    const minRadius = (level1Count * arcPerBranch) / (2 * Math.PI);

    return {
      level1: Math.max(320, minRadius),
      level2: Math.max(320, minRadius) + Math.sqrt(avgSubtreeSize) * 90,
      level3: Math.max(320, minRadius) + Math.sqrt(avgSubtreeSize) * 160,
      level4: Math.max(320, minRadius) + Math.sqrt(avgSubtreeSize) * 220,
    };
  },

  resolveCollisionsSubtreeAware(tree, nodeW, nodeH) {
    // Pass 1: resolve collisions WITHIN each level-1 subtree independently
    tree.children.forEach(branch => {
      const subtreeNodes = flattenTree(branch);
      const branchX = branch.absX;
      const branchY = branch.absY;
      LayoutEngine.resolveCollisions(subtreeNodes, nodeW, nodeH, 150);
      LayoutEngine.centerSubtreeAroundAnchor(subtreeNodes, branchX, branchY);
    });

    // Pass 2: resolve collisions between subtree BOUNDING BOXES
    LayoutEngine.resolveSubtreeBoundingBoxCollisions(tree.children, 60);

    // Pass 3: light global pass
    LayoutEngine.resolveCollisions(flattenTree(tree), nodeW, nodeH, 20);
  },

  centerSubtreeAroundAnchor(subtreeNodes, anchorX, anchorY) {
    if (!subtreeNodes.length) return;
    const branchRoot = subtreeNodes[0]; 
    const dx = anchorX - branchRoot.absX;
    const dy = anchorY - branchRoot.absY;
    subtreeNodes.forEach(n => {
      n.absX += dx;
      n.absY += dy;
    });
  },

  resolveSubtreeBoundingBoxCollisions(branches, padding) {
    branches.forEach(branch => {
      LayoutEngine.recomputeBbox(branch, padding);
    });

    for (let iter = 0; iter < 100; iter++) {
      let moved = false;
      for (let i = 0; i < branches.length; i++) {
        for (let j = i + 1; j < branches.length; j++) {
          const a = branches[i];
          const b = branches[j];
          const overlapX = Math.min(a._bbox.maxX, b._bbox.maxX) - Math.max(a._bbox.minX, b._bbox.minX);
          const overlapY = Math.min(a._bbox.maxY, b._bbox.maxY) - Math.max(a._bbox.minY, b._bbox.minY);

          if (overlapX > 0 && overlapY > 0) {
            if (overlapX < overlapY) {
              const push = (overlapX / 2 + 1) * Math.sign(b.absX - a.absX || 1);
              LayoutEngine.shiftSubtree(a, -push, 0);
              LayoutEngine.shiftSubtree(b,  push, 0);
            } else {
              const push = (overlapY / 2 + 1) * Math.sign(b.absY - a.absY || 1);
              LayoutEngine.shiftSubtree(a, 0, -push);
              LayoutEngine.shiftSubtree(b, 0,  push);
            }
            LayoutEngine.recomputeBbox(a, padding); 
            LayoutEngine.recomputeBbox(b, padding);
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
  },

  recomputeBbox(branch, padding = 60) {
    const nodes = flattenTree(branch);
    branch._bbox = {
      minX: Math.min(...nodes.map(n => n.absX)) - padding,
      maxX: Math.max(...nodes.map(n => n.absX)) + padding,
      minY: Math.min(...nodes.map(n => n.absY)) - padding,
      maxY: Math.max(...nodes.map(n => n.absY)) + padding,
    };
  },

  shiftSubtree(branchRoot, dx, dy) {
    flattenTree(branchRoot).forEach(n => {
      n.absX += dx;
      n.absY += dy;
    });
  },

  resolveCollisions(nodes, nodeW, nodeH, maxIterations = 200) {
    const W = nodeW + 36;
    const H = nodeH + 24;

    for (let iter = 0; iter < maxIterations; iter++) {
      let anyMoved = false;

      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          const dx = b.absX - a.absX;
          const dy = b.absY - a.absY;
          const overlapX = W - Math.abs(dx);
          const overlapY = H - Math.abs(dy);

          if (overlapX > 0 && overlapY > 0) {
            if (overlapX < overlapY) {
              const push = (overlapX / 2 + 1) * Math.sign(dx || 1);
              a.absX -= push;
              b.absX += push;
            } else {
              const push = (overlapY / 2 + 1) * Math.sign(dy || 1);
              a.absY -= push;
              b.absY += push;
            }
            anyMoved = true;
          }
        }
      }

      if (!anyMoved) break;
    }
  },

  centerInCanvas(tree, canvas) {
    const nodes = flattenTree(tree);
    const minX = Math.min(...nodes.map(n => n.absX));
    const maxX = Math.max(...nodes.map(n => n.absX));
    const minY = Math.min(...nodes.map(n => n.absY));
    const maxY = Math.max(...nodes.map(n => n.absY));
    const mapW = maxX - minX;
    const mapH = maxY - minY;
    const offsetX = (canvas.width - mapW) / 2 - minX;
    const offsetY = (canvas.height - mapH) / 2 - minY;
    nodes.forEach(n => { n.absX += offsetX; n.absY += offsetY; });
  }
};