const ELK = require('elkjs/lib/elk.bundled.js');

const elk = new ELK();

function buildElkGraph(rootNode) {
  // Convert your node tree into ELK's expected format
  // Each node needs: id, width, height (use actual rendered dimensions)
  // Each edge needs: id, source (parent id), target (child id)
  const nodes = [];
  const edges = [];

  function traverse(node) {
    nodes.push({
      id: node.id,
      width: node.width || 180,
      height: node.height || 60,
    });
    if (node.children) {
      for (const child of node.children) {
        edges.push({
          id: `e-${node.id}-${child.id}`,
          sources: [node.id],
          targets: [child.id],
        });
        traverse(child);
      }
    }
  }

  traverse(rootNode);
  return { id: 'root', children: nodes, edges };
}

const ELK_OPTIONS = {
  radial: {
    'elk.algorithm': 'org.eclipse.elk.radial',
    'elk.radial.compactor': 'NONE',
    'elk.radial.wedgeCriteria': 'NODE_SIZE',
    'elk.spacing.nodeNode': '60',
    'elk.radial.centerOnRoot': 'true',
  },
  horizontalTree: {
    'elk.algorithm': 'org.eclipse.elk.layered',
    'elk.direction': 'RIGHT',
    'elk.spacing.nodeNode': '40',
    'elk.layered.spacing.nodeNodeBetweenLayers': '80',
    'elk.edgeRouting': 'SPLINES',
    'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
    'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
  },
  verticalTree: {
    'elk.algorithm': 'org.eclipse.elk.layered',
    'elk.direction': 'DOWN',
    'elk.spacing.nodeNode': '40',
    'elk.layered.spacing.nodeNodeBetweenLayers': '80',
    'elk.edgeRouting': 'SPLINES',
    'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
    'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
  },
  binaryTree: {
    'elk.algorithm': 'org.eclipse.elk.layered',
    'elk.direction': 'DOWN',
    'elk.spacing.nodeNode': '60',
    'elk.layered.spacing.nodeNodeBetweenLayers': '100',
    'elk.edgeRouting': 'SPLINES',
    'elk.layered.nodePlacement.strategy': 'SIMPLE',
  },
  fishbone: {
    'elk.algorithm': 'org.eclipse.elk.layered',
    'elk.direction': 'LEFT',
    'elk.spacing.nodeNode': '30',
    'elk.layered.spacing.nodeNodeBetweenLayers': '60',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  },
  quadrant: {
    'elk.algorithm': 'org.eclipse.elk.force',
    'elk.force.iterations': '300',
    'elk.spacing.nodeNode': '60',
    'elk.edgeRouting': 'SPLINES',
  },
  verticalList: {
    'elk.algorithm': 'org.eclipse.elk.layered',
    'elk.direction': 'DOWN',
    'elk.spacing.nodeNode': '20',
    'elk.layered.spacing.nodeNodeBetweenLayers': '40',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.layered.nodePlacement.strategy': 'SIMPLE',
  },
  sequence: {
    'elk.algorithm': 'org.eclipse.elk.layered',
    'elk.direction': 'RIGHT',
    'elk.spacing.nodeNode': '50',
    'elk.layered.spacing.nodeNodeBetweenLayers': '100',
    'elk.edgeRouting': 'SPLINES',
  },
};

window.computeLayout = async function computeLayout(rootNode, layoutType) {
  const graph = buildElkGraph(rootNode);
  graph.layoutOptions = ELK_OPTIONS[layoutType] || ELK_OPTIONS.verticalTree;

  const result = await elk.layout(graph);

  // Build a lookup map: nodeId -> {x, y}
  const positionMap = {};
  for (const n of result.children) {
    positionMap[n.id] = { x: n.x, y: n.y };
  }

  // Apply positions back to your node tree
  function applyPositions(node) {
    const pos = positionMap[node.id];
    if (pos) {
      node.x = pos.x;
      node.y = pos.y;
    }
    if (node.children) node.children.forEach(applyPositions);
  }

  applyPositions(rootNode);
  return rootNode;
}