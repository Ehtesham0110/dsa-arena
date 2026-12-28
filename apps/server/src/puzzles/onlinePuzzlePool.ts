import type { PuzzleDefinition } from '@dsa-arena/shared';

/**
 * Server-private competitive puzzle bank for authoritative Online 1v1 matches.
 * Every question ID, prompt, option set, answer key, and explanation is
 * strictly independent of `apps/web/src/data/offlineAiPuzzles.ts` and must
 * NEVER be imported by `@dsa-arena/shared` or `apps/web`.
 */
export const ONLINE_PUZZLE_POOL: readonly PuzzleDefinition[] = [
  // =========================================================================
  // 1. CODE TRACING (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'srv-trace-easy-product',
    category: 'CODE_TRACING',
    topic: 'Loops & Conditionals',
    difficulty: 'easy',
    question: 'What value does `res` hold after the loop executes?',
    codeSnippet: [
      'let res = 1;',
      'for (let k = 2; k <= 5; k++) {',
      '  if (k % 2 === 1) res *= k;',
      '}',
    ].join('\n'),
    options: ['15', '10', '120', '8'],
    correctOptionIndex: 0,
    explanation:
      'Only odd values k = 3 and k = 5 satisfy k % 2 === 1, so res becomes 1 * 3 * 5 = 15.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-trace-easy-queue-sim',
    category: 'CODE_TRACING',
    topic: 'Stacks and Queues',
    difficulty: 'easy',
    question: 'What array remains in `q` after these queue operations complete?',
    codeSnippet: [
      'const q = [10, 20];',
      'q.push(q.shift() + 5);',
      'q.push(40);',
      'q.shift();',
    ].join('\n'),
    options: ['[20, 15, 40]', '[15, 40]', '[25, 40]', '[20, 40]'],
    correctOptionIndex: 1,
    explanation:
      'First shift() removes 10 and pushes 15 ([20, 15]); pushing 40 gives [20, 15, 40]; final shift() removes 20 -> [15, 40].',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-trace-med-recursion-sum',
    category: 'CODE_TRACING',
    topic: 'Recursion',
    difficulty: 'medium',
    question: 'What integer does `calc(6)` return?',
    codeSnippet: [
      'function calc(n) {',
      '  if (n <= 0) return 2;',
      '  return calc(n - 2) + n;',
      '}',
    ].join('\n'),
    options: ['12', '14', '10', '8'],
    correctOptionIndex: 1,
    explanation:
      'calc(6) = calc(4) + 6 = (calc(2) + 4) + 6 = (calc(0) + 2) + 10 = 2 + 2 + 4 + 6 = 14.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-trace-med-sliding-window',
    category: 'CODE_TRACING',
    topic: 'Two Pointers',
    difficulty: 'medium',
    question: 'What value does `best` equal after scanning `nums = [4, 2, 7, 1, 5]`?',
    codeSnippet: [
      'let best = 0, cur = 0, l = 0;',
      'for (let r = 0; r < nums.length; r++) {',
      '  cur += nums[r];',
      '  if (r - l + 1 === 3) { best = Math.max(best, cur); cur -= nums[l++]; }',
      '}',
    ].join('\n'),
    options: ['10', '13', '14', '11'],
    correctOptionIndex: 1,
    explanation:
      'Windows of length 3 have sums 4+2+7=13, 2+7+1=10, and 7+1+5=13, so best is 13.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-trace-hard-bitwise-pop',
    category: 'CODE_TRACING',
    topic: 'Bit Manipulation',
    difficulty: 'hard',
    question: 'How many iterations does this Brian Kernighan loop execute for `n = 54`?',
    codeSnippet: [
      'let n = 54, count = 0;',
      'while (n > 0) {',
      '  n &= (n - 1);',
      '  count++;',
      '}',
    ].join('\n'),
    options: ['3', '4', '5', '6'],
    correctOptionIndex: 1,
    explanation:
      '54 in binary is 110110, which has four set bits; n &= (n - 1) clears one set bit per step -> 4 iterations.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-trace-hard-robber-dp',
    category: 'CODE_TRACING',
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question: 'What value does `prev1` hold after evaluating `[3, 8, 5, 9, 2]`?',
    codeSnippet: [
      'let prev2 = 0, prev1 = 0;',
      'for (const v of [3, 8, 5, 9, 2]) {',
      '  const next = Math.max(prev1, prev2 + v);',
      '  prev2 = prev1; prev1 = next;',
      '}',
    ].join('\n'),
    options: ['15', '17', '14', '12'],
    correctOptionIndex: 1,
    explanation:
      'Non-adjacent DP tracks max sum: [3, 8, 8, 17, 17] (picking 8 and 9 gives 17).',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 2. DATA STRUCTURES (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'srv-ds-easy-deque-ops',
    category: 'DATA_STRUCTURES',
    topic: 'Stacks and Queues',
    difficulty: 'easy',
    question:
      'Which linear container supports O(1) insertion and deletion at BOTH its front and back ends?',
    options: ['Singly Linked Stack', 'Double-Ended Queue (Deque)', 'Binary Max-Heap', 'Sorted Array'],
    correctOptionIndex: 1,
    explanation:
      'A deque (double-ended queue) exposes O(1) pushFront, popFront, pushBack, and popBack operations.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-easy-bst-height',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'easy',
    question:
      'In a valid Binary Search Tree, where is the node with the maximum key guaranteed to reside?',
    options: [
      'The leftmost leaf',
      'The rightmost node without a right child',
      'Always the root node',
      'The deepest left child of the root',
    ],
    correctOptionIndex: 1,
    explanation:
      'Every right child holds keys greater than its parent, so following right pointers until null reaches the maximum key.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-easy-linked-insert',
    category: 'DATA_STRUCTURES',
    topic: 'Linked Lists',
    difficulty: 'easy',
    question:
      'Given a direct reference to a middle node `p` in a singly linked list, how fast can you insert a new node right after `p`?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 0,
    explanation:
      'Inserting after a known node `p` only updates two `next` pointers (`newNode.next = p.next; p.next = newNode`), taking O(1).',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-med-max-heap-pop',
    category: 'DATA_STRUCTURES',
    topic: 'Heaps',
    difficulty: 'medium',
    question:
      'When extracting the maximum element from an n-element binary max-heap, what is the worst-case time complexity?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 1,
    explanation:
      'Popping swaps the last element into the root and sifts down along at most floor(log2 n) tree levels -> O(log n).',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-postorder-eval',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'medium',
    question:
      'Which binary tree traversal naturally evaluates an arithmetic expression tree from leaves upward to the root?',
    options: ['Pre-order', 'In-order', 'Post-order', 'Level-order'],
    correctOptionIndex: 2,
    explanation:
      'Post-order evaluates the left operand, evaluates the right operand, and then applies the operator stored at the parent node.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-hard-trie-lookup',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'hard',
    question:
      'What is the worst-case lookup time for a key of length L in a standard Trie storing W strings?',
    options: ['O(W)', 'O(L)', 'O(log W)', 'O(W * L)'],
    correctOptionIndex: 1,
    explanation:
      'A Trie transitions one character per edge along the key, inspecting at most L nodes regardless of total dictionary size W.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-ds-hard-dsu-rank',
    category: 'DATA_STRUCTURES',
    topic: 'Disjoint Set Union',
    difficulty: 'hard',
    question:
      'Why does Union by Rank attach the shorter-rank root beneath the taller-rank root without path compression?',
    options: [
      'To keep every tree height bounded by O(log n)',
      'To sort all component representatives',
      'To guarantee O(1) worst-case Find without parent pointers',
      'To avoid storing edge weights in Kruskal',
    ],
    correctOptionIndex: 0,
    explanation:
      'Increasing rank only on equal-rank merges ensures a tree of rank r has at least 2^r nodes, bounding height by floor(log2 n).',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 3. DEBUGGING (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'srv-debug-easy-empty-max',
    category: 'DEBUGGING',
    topic: 'Arrays',
    difficulty: 'easy',
    question: 'Why does `findMax([-9, -4, -12])` incorrectly return `0`?',
    codeSnippet: [
      'function findMax(nums) {',
      '  let maxVal = 0;',
      '  for (const x of nums) if (x > maxVal) maxVal = x;',
      '  return maxVal;',
      '}',
    ].join('\n'),
    options: [
      '`for..of` skips index 0 in JavaScript',
      'Initializing `maxVal = 0` fails when every array value is negative',
      '`x > maxVal` should be `x < maxVal`',
      '`nums` must be sorted ascending before iterating',
    ],
    correctOptionIndex: 1,
    explanation:
      'All elements are below 0, so `x > 0` is never true; `maxVal` should start at `nums[0]` (or `-Infinity`).',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-debug-easy-stack-pop',
    category: 'DEBUGGING',
    topic: 'Stacks and Queues',
    difficulty: 'easy',
    question: 'Why does `isBalanced(")(")` erroneously return `true`?',
    codeSnippet: [
      'function isBalanced(s) {',
      '  let depth = 0;',
      '  for (const ch of s) depth += (ch === "(") ? 1 : -1;',
      '  return depth === 0;',
      '}',
    ].join('\n'),
    options: [
      '`depth` should decrement on `"("`',
      'It never checks whether `depth` drops below zero mid-scan',
      'String length must be a power of two',
      '`return depth === 0` returns false on empty strings',
    ],
    correctOptionIndex: 1,
    explanation:
      '")(" reaches depth -1 on the first character and 0 at the end; a closing paren before an opening one must fail immediately.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-debug-med-mid-overflow',
    category: 'DEBUGGING',
    topic: 'Searching',
    difficulty: 'medium',
    question: 'Why can `mid = Math.floor((lo + hi) / 2)` fail in fixed-width 32-bit signed integers?',
    codeSnippet: [
      'int mid = (lo + hi) / 2;',
    ].join('\n'),
    options: [
      'Integer division rounds up instead of down',
      '`lo + hi` can overflow 32-bit `INT_MAX` before dividing by 2',
      '`mid` skips even array indices',
      'Binary search requires `(hi - lo)` to stay negative',
    ],
    correctOptionIndex: 1,
    explanation:
      'When lo + hi exceeds INT_MAX, signed overflow yields a negative midpoint; `lo + (hi - lo) / 2` avoids overflow.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-debug-med-mergesort-base',
    category: 'DEBUGGING',
    topic: 'Recursion',
    difficulty: 'medium',
    question: 'Why does this recursive `mergeSort` trigger a stack overflow on `[5, 2]`?',
    codeSnippet: [
      'function sortRange(a, l, r) {',
      '  if (l > r) return;',
      '  const m = (l + r) >> 1;',
      '  sortRange(a, l, m); sortRange(a, m + 1, r);',
      '}',
    ].join('\n'),
    options: [
      'The right recursive call should start at `m` instead of `m + 1`',
      'Base case `l > r` misses single-element ranges (`l === r`)',
      '`>> 1` cannot compute midpoints for odd lengths',
      '`a` must be copied before checking `l > r`',
    ],
    correctOptionIndex: 1,
    explanation:
      'When l === r (single element), l > r is false and m equals l, recursing infinitely on sortRange(a, l, l). It must be `if (l >= r) return;`.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-debug-hard-dijkstra-stale',
    category: 'DEBUGGING',
    topic: 'Graphs',
    difficulty: 'hard',
    question: 'Why is this Dijkstra loop slow (`O(V^2 log E)` or worse) when duplicate heap entries accumulate?',
    codeSnippet: [
      'while (!pq.isEmpty()) {',
      '  const [d, u] = pq.popMin();',
      '  for (const [v, w] of adj[u]) {',
      '    if (d + w < dist[v]) { dist[v] = d + w; pq.push([dist[v], v]); }',
      '  }',
      '}',
    ].join('\n'),
    options: [
      'It omits `if (d > dist[u]) continue;` to skip stale queue entries',
      '`pq` must be a LIFO stack instead of a min-heap',
      'Edge weights must be negated before pushing',
      '`d + w < dist[v]` misses equal-cost alternate parents',
    ],
    correctOptionIndex: 0,
    explanation:
      'Without skipping stale entries where d !== dist[u] (or d > dist[u]), outdated distances re-scan adjacency lists unnecessarily.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-debug-hard-lcs-reset',
    category: 'DEBUGGING',
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question: 'What bug breaks Longest Common Subsequence when characters match?',
    codeSnippet: [
      'if (a[i - 1] === b[j - 1]) {',
      '  dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);',
      '} else {',
      '  dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);',
      '}',
    ].join('\n'),
    options: [
      'The match branch must use `dp[i - 1][j - 1] + 1` instead of ignoring the diagonal',
      'Mismatch must reset `dp[i][j]` to 0 (that is for substring, not subsequence)',
      'Loop indices must iterate backward from `a.length` to 1',
      'Characters should be compared at `a[i]` and `b[j]` without `- 1`',
    ],
    correctOptionIndex: 0,
    explanation:
      'When a[i - 1] === b[j - 1], extending the LCS of prefixes (i - 1, j - 1) adds 1 via `dp[i - 1][j - 1] + 1`.',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 4. ALGORITHM TRACING (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'srv-algo-easy-selection-pass',
    category: 'ALGORITHM_TRACING',
    topic: 'Sorting',
    difficulty: 'easy',
    question:
      'During ascending Selection Sort on `[29, 10, 14, 37, 13]`, what is the array immediately after the first swap (`i = 0`)?',
    options: [
      '[10, 29, 14, 37, 13]',
      '[10, 13, 14, 29, 37]',
      '[13, 10, 14, 37, 29]',
      '[14, 10, 29, 37, 13]',
    ],
    correctOptionIndex: 0,
    explanation:
      'Pass i = 0 scans indices 0..4, finds minimum value 10 at index 1, and swaps index 0 with index 1 -> [10, 29, 14, 37, 13].',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-algo-easy-lower-bound',
    category: 'ALGORITHM_TRACING',
    topic: 'Searching',
    difficulty: 'easy',
    question:
      'In `[2, 5, 5, 5, 9, 12]`, which 0-based index does `lowerBound(arr, 5)` (first index >= 5) return?',
    options: ['0', '1', '2', '3'],
    correctOptionIndex: 1,
    explanation:
      'The earliest index where arr[idx] >= 5 is index 1 (first occurrence of 5).',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-algo-med-dfs-postorder',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
    difficulty: 'medium',
    question:
      'In a directed acyclic graph with dependencies `A -> B`, `A -> C`, `B -> D`, `C -> D`, which vertex MUST appear FIRST in every valid topological ordering?',
    options: ['A', 'B', 'C', 'D'],
    correctOptionIndex: 0,
    explanation:
      'Only vertex A has in-degree 0; both B and C depend on A, and D depends on both B and C.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-quickselect-part',
    category: 'ALGORITHM_TRACING',
    topic: 'Sorting',
    difficulty: 'medium',
    question:
      'Using Lomuto partition on `[9, 3, 7, 1, 5]` with pivot `5` (last element), which subarray holds elements strictly less than `5`?',
    options: ['[3, 1]', '[9, 7]', '[3, 1, 5]', '[1, 5, 7]'],
    correctOptionIndex: 0,
    explanation:
      'Scanning left-to-right swaps 3 and 1 before pivot 5, placing [3, 1] left of index 2 where pivot 5 lands.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-hard-bellman-neg',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
    difficulty: 'hard',
    question:
      'How many edge-relaxation passes does Bellman-Ford perform before checking for negative-weight cycles on a V-vertex graph?',
    options: ['V - 1 passes', 'V + 1 passes', 'E passes', 'log V passes'],
    correctOptionIndex: 0,
    explanation:
      'Any shortest simple path has at most V - 1 edges; V - 1 relaxation rounds settle all distances unless a V-th pass still improves one.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-algo-hard-edit-dist',
    category: 'ALGORITHM_TRACING',
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question:
      'What is the minimum Levenshtein edit distance (insert, delete, replace) to transform `"cat"` into `"cut"` vs `"cats"`?',
    options: [
      '1 for "cut" and 1 for "cats"',
      '2 for "cut" and 1 for "cats"',
      '1 for "cut" and 2 for "cats"',
      '0 for "cut" and 1 for "cats"',
    ],
    correctOptionIndex: 0,
    explanation:
      'One substitution ("a" -> "u") turns "cat" into "cut" (distance 1), and one insertion ("s") gives "cats" (distance 1).',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 5. TIME & SPACE COMPLEXITY (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'srv-comp-easy-linear-scan',
    category: 'COMPLEXITY',
    topic: 'Time Complexity',
    difficulty: 'easy',
    question:
      'What are the worst-case time and auxiliary space complexities of scanning an unsorted array to find its minimum element?',
    options: [
      'O(n) time, O(1) space',
      'O(log n) time, O(1) space',
      'O(n) time, O(n) space',
      'O(n log n) time, O(1) space',
    ],
    correctOptionIndex: 0,
    explanation:
      'Every element must be inspected once in O(n) time while tracking a single running minimum variable in O(1) extra space.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-easy-dfs-rec-space',
    category: 'COMPLEXITY',
    topic: 'Space Complexity',
    difficulty: 'easy',
    question:
      'What is the worst-case call-stack auxiliary space of recursive DFS on a skewed binary tree of n nodes?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 2,
    explanation:
      'A completely skewed tree degrades into a chain of height n - 1, placing up to O(n) stack frames concurrently.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-med-two-sum-hash',
    category: 'COMPLEXITY',
    topic: 'Time Complexity',
    difficulty: 'medium',
    question:
      'Solving Two-Sum on an unsorted array of n numbers using a hash map trades extra memory for what average time complexity?',
    options: ['O(n) time, O(n) space', 'O(n log n) time, O(1) space', 'O(n^2) time, O(1) space', 'O(log n) time, O(n) space'],
    correctOptionIndex: 0,
    explanation:
      'Each complement lookup and insert into the hash map takes O(1) expected time, yielding O(n) time and O(n) space.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-heapsort-space',
    category: 'COMPLEXITY',
    topic: 'Sorting',
    difficulty: 'medium',
    question:
      'What are the worst-case time and auxiliary space complexities of in-place iterative Heapsort?',
    options: [
      'O(n log n) time, O(1) space',
      'O(n log n) time, O(n) space',
      'O(n^2) time, O(1) space',
      'O(n) time, O(log n) space',
    ],
    correctOptionIndex: 0,
    explanation:
      'Building the heap takes O(n) and n extract-max steps take O(n log n), while iterative sift-down runs strictly in O(1) extra space.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-hard-adj-matrix',
    category: 'COMPLEXITY',
    topic: 'Space Complexity',
    difficulty: 'hard',
    question:
      'What space complexity is required to store an unweighted directed graph of V vertices and E edges as an adjacency matrix?',
    options: ['O(V + E)', 'O(V^2)', 'O(E log V)', 'O(V * E)'],
    correctOptionIndex: 1,
    explanation:
      'An adjacency matrix allocates a V x V grid regardless of how sparse E is, taking Theta(V^2) space.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-comp-hard-sliding-window-k',
    category: 'COMPLEXITY',
    topic: 'Two Pointers',
    difficulty: 'hard',
    question:
      'Why does a monotonic-deque sliding-window maximum over an array of length n take O(n) total time?',
    options: [
      'Each index enters and leaves the deque at most once',
      'The deque re-sorts all k elements in O(1) time',
      'Binary search trims the deque in O(1) total steps',
      'Only every k-th element is ever pushed into the deque',
    ],
    correctOptionIndex: 0,
    explanation:
      'Each array element is pushed once and popped at most once across all n steps, giving amortized O(1) per element -> O(n) total.',
    timeLimitSeconds: 30,
  },
];
