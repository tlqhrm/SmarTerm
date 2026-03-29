// ── Split pane tree data structure ───────────────────────────────

export interface LeafNode {
  type: "leaf";
  panelId: string;
  flex: number;
}

export interface ContainerNode {
  type: "container";
  direction: "row" | "column";
  children: SplitNode[];
  flex: number;
}

export type SplitNode = LeafNode | ContainerNode;

let nextPanelCounter = 0;

export function setPanelCounter(value: number): void {
  nextPanelCounter = value;
}

export function generatePanelId(): string {
  return `panel-${++nextPanelCounter}`;
}

export function getMaxPanelNumber(tree: SplitNode): number {
  if (tree.type === "leaf") {
    const m = tree.panelId.match(/^panel-(\d+)$/);
    return m ? parseInt(m[1], 10) : 0;
  }
  return Math.max(0, ...tree.children.map(getMaxPanelNumber));
}

// ── Create initial single-panel layout ──────────────────────────
export function createLeaf(panelId?: string): LeafNode {
  return { type: "leaf", panelId: panelId ?? generatePanelId(), flex: 1 };
}

// ── Split a panel into two ──────────────────────────────────────
export function splitPanel(
  tree: SplitNode,
  targetPanelId: string,
  direction: "row" | "column",
): { tree: SplitNode; newPanelId: string } | null {
  if (tree.type === "leaf") {
    if (tree.panelId === targetPanelId) {
      const newPanelId = generatePanelId();
      return {
        tree: {
          type: "container",
          direction,
          children: [
            { type: "leaf", panelId: targetPanelId, flex: 1 },
            { type: "leaf", panelId: newPanelId, flex: 1 },
          ],
          flex: tree.flex,
        },
        newPanelId,
      };
    }
    return null;
  }

  // Container: recurse into children
  for (let i = 0; i < tree.children.length; i++) {
    const result = splitPanel(tree.children[i], targetPanelId, direction);
    if (result) {
      const newChildren = [...tree.children];
      newChildren[i] = result.tree;
      return {
        tree: { ...tree, children: newChildren },
        newPanelId: result.newPanelId,
      };
    }
  }
  return null;
}

// ── Remove a panel ──────────────────────────────────────────────
export function removePanel(tree: SplitNode, panelId: string): SplitNode | null {
  if (tree.type === "leaf") {
    return tree.panelId === panelId ? null : tree;
  }

  const remaining: SplitNode[] = [];
  for (const child of tree.children) {
    const result = removePanel(child, panelId);
    if (result !== null) remaining.push(result);
  }

  if (remaining.length === 0) return null;
  if (remaining.length === 1) {
    // Collapse: promote the single child, preserve parent flex
    return { ...remaining[0], flex: tree.flex };
  }
  return { ...tree, children: remaining };
}

// ── Get all panel IDs in order ──────────────────────────────────
export function getAllPanelIds(tree: SplitNode): string[] {
  if (tree.type === "leaf") return [tree.panelId];
  return tree.children.flatMap(getAllPanelIds);
}

// ── Get next/prev panel ID for focus navigation ─────────────────
export function getAdjacentPanelId(
  tree: SplitNode,
  currentPanelId: string,
  direction: "next" | "prev",
): string | null {
  const ids = getAllPanelIds(tree);
  const idx = ids.indexOf(currentPanelId);
  if (idx === -1) return null;

  if (direction === "next") {
    return ids[(idx + 1) % ids.length];
  } else {
    return ids[(idx - 1 + ids.length) % ids.length];
  }
}

// ── Swap two leaf panels in the tree ─────────────────────────────
// For same-parent leaves: React detects key reorder → DOM move (content preserved)
// For cross-parent leaves: React treats as unmount/mount (content lost, PTY still running)
export function swapLeaves(tree: SplitNode, idA: string, idB: string): SplitNode {
  if (tree.type === "leaf") return tree;

  const leafA = findLeaf(tree, idA);
  const leafB = findLeaf(tree, idB);
  if (!leafA || !leafB) return tree;

  return mapLeaves(tree, (leaf) => {
    if (leaf.panelId === idA) return { ...leafB, flex: leaf.flex };
    if (leaf.panelId === idB) return { ...leafA, flex: leaf.flex };
    return leaf;
  });
}

function findLeaf(tree: SplitNode, panelId: string): LeafNode | null {
  if (tree.type === "leaf") return tree.panelId === panelId ? tree : null;
  for (const child of tree.children) {
    const found = findLeaf(child, panelId);
    if (found) return found;
  }
  return null;
}

function mapLeaves(tree: SplitNode, fn: (leaf: LeafNode) => LeafNode): SplitNode {
  if (tree.type === "leaf") return fn(tree);
  return {
    ...tree,
    children: tree.children.map((child) => mapLeaves(child, fn)),
  };
}

// ── Update flex ratio for a child at a given path ───────────────
export function updateFlex(
  tree: SplitNode,
  panelId: string,
  newFlex: number,
): SplitNode {
  if (tree.type === "leaf") {
    if (tree.panelId === panelId) return { ...tree, flex: newFlex };
    return tree;
  }
  return {
    ...tree,
    children: tree.children.map((c) => updateFlex(c, panelId, newFlex)),
  };
}
