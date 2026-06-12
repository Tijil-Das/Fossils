function flattenTree(node) {
  let list = [node];
  if (node.children) {
    node.children.forEach(c => list.push(...flattenTree(c)));
  }
  return list;
}

function layoutTree(rootNode, canvas) {
  const LEVEL_X    = [60, 340, 640, 920, 1180, 1440, 1700]; // Extended just in case
  const NODE_H     = 60;
  const V_GAP      = 28;

  // ── Pass 1: count leaves per subtree ──────────────────────
  function countLeaves(node) {
    if (!node.children || node.children.length === 0) {
      node._leaves = 1;
    } else {
      node._leaves = node.children.reduce((s, c) => s + countLeaves(c), 0);
    }
    return node._leaves;
  }

  // ── Pass 2: assign Y by leaf index ────────────────────────
  let leafIndex = 0;

  function assignY(node) {
    if (!node.children || node.children.length === 0) {
      // Leaf: assign next slot
      node._topY  = leafIndex * (NODE_H + V_GAP);
      node._botY  = node._topY + NODE_H;
      leafIndex++;
    } else {
      // Internal: recurse first, then center between children
      node.children.forEach(c => assignY(c));
      node._topY = node.children[0]._topY;
      node._botY = node.children[node.children.length - 1]._botY;
    }
    node._centerY = (node._topY + node._botY) / 2;
  }

  // ── Pass 3: write absX and absY ───────────────────────────
  function assignX(node, depth) {
    node.absX = LEVEL_X[Math.min(depth, LEVEL_X.length - 1)];
    node.absY = node._centerY;
    node._depth = depth;
    (node.children || []).forEach(c => assignX(c, depth + 1));
  }

  // ── Run all passes ─────────────────────────────────────────
  countLeaves(rootNode);
  assignY(rootNode);
  assignX(rootNode, 0);

  // ── Center entire map vertically on screen ─────────────────
  const allNodes = flattenTree(rootNode);
  const minY = Math.min(...allNodes.map(n => n.absY));
  const maxY = Math.max(...allNodes.map(n => n.absY));
  const mapHeight = maxY - minY;
  const offsetY = (window.innerHeight / 2) - (mapHeight / 2) - minY;
  allNodes.forEach(n => n.absY += offsetY);

  // ── Apply to DOM ───────────────────────────────────────────
  allNodes.forEach(node => {
    const el = document.getElementById(`node-${node.id}`);
    if (el) {
      el.style.left = node.absX + "px";
      el.style.top  = node.absY + "px";
      el.style.position = "absolute";
    }
  });

  // Verify it worked:
  // console.log(`Nodes Layout Computed. Sample node X: ${rootNode.absX}`);
}

const LayoutEngine = {
  radial: layoutTree,
  tree: layoutTree,
  fishbone: layoutTree,
  quadrant: layoutTree
};