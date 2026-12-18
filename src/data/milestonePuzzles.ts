import type { PuzzleDefinition } from '../engine/types';

export const MILESTONE_PUZZLES: readonly PuzzleDefinition[] = [
  // =========================================================================
  // 1. CODE TRACING (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'trace-easy-loop',
    category: 'CODE_TRACING',
    topic: 'Loops & Conditionals',
    difficulty: 'easy',
    question: 'What value of `sum` does this loop print at the end?',
    codeSnippet: [
      'let sum = 0;',
      'for (let i = 1; i <= 4; i++) {',
      '  sum += (i % 2 === 0) ? i * 2 : 1;',
      '}',
    ].join('\n'),
    options: ['10', '12', '14', '16'],
    correctOptionIndex: 2,
    explanation:
      'For i = 1, 2, 3, 4 the additions are 1 + 4 + 1 + 8 = 14.',
    timeLimitSeconds: 20,
  },
  {
    id: 'trace-easy-stack',
    category: 'CODE_TRACING',
    topic: 'Stack Operations',
    difficulty: 'easy',
    question: 'What is the final contents of stack `st` (bottom to top)?',
    codeSnippet: [
      'const st = [];',
      'st.push(3); st.push(7); st.pop();',
      'st.push(5);',
      'st.push(st[st.length - 1] + 2);',
    ].join('\n'),
    options: ['[3, 5, 7]', '[3, 7, 5]', '[3, 5, 9]', '[7, 5, 7]'],
    correctOptionIndex: 0,
    explanation:
      'After push(3), push(7), pop() leaves [3]; push(5) gives [3, 5], and pushing top + 2 adds 7 -> [3, 5, 7].',
    timeLimitSeconds: 20,
  },
  {
    id: 'trace-med-recursion',
    category: 'CODE_TRACING',
    topic: 'Recursion',
    difficulty: 'medium',
    question: 'What does `f(5)` return?',
    codeSnippet: [
      'function f(n) {',
      '  if (n <= 1) return 1;',
      '  return f(n - 1) + f(n - 2);',
      '}',
    ].join('\n'),
    options: ['5', '8', '13', '6'],
    correctOptionIndex: 1,
    explanation:
      'f(0)=1, f(1)=1, f(2)=2, f(3)=3, f(4)=5, so f(5) = 5 + 3 = 8.',
    timeLimitSeconds: 25,
  },
  {
    id: 'trace-med-two-pointer',
    category: 'CODE_TRACING',
    topic: 'Two Pointers',
    difficulty: 'medium',
    question: 'How many loop iterations run before `l` and `r` stop on `[2, 3, 5, 7, 11]`?',
    codeSnippet: [
      'let l = 0, r = 4, steps = 0;',
      'while (l < r) {',
      '  steps++; const s = arr[l] + arr[r];',
      '  if (s === 10) break; else if (s < 10) l++; else r--;',
      '}',
    ].join('\n'),
    options: ['1', '2', '3', '4'],
    correctOptionIndex: 2,
    explanation:
      'Step 1: 2+11=13 -> r=3; Step 2: 2+7=9 -> l=1; Step 3: 3+7=10 -> break (3 steps).',
    timeLimitSeconds: 25,
  },
  {
    id: 'trace-hard-bitmask',
    category: 'CODE_TRACING',
    topic: 'Bit Manipulation',
    difficulty: 'hard',
    question: 'What decimal value does `mask` hold after the loop finishes?',
    codeSnippet: [
      'let mask = 0;',
      'for (const x of [1, 3, 1, 2]) {',
      '  mask ^= (1 << x);',
      '}',
    ].join('\n'),
    options: ['6', '12', '14', '10'],
    correctOptionIndex: 1,
    explanation:
      'Bit 1 toggles twice (cancels out), leaving bits 3 (8) and 2 (4) set: 8 + 4 = 12.',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 2. DATA STRUCTURES (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'ds-easy-stack-lifo',
    category: 'DATA_STRUCTURES',
    topic: 'Stacks',
    difficulty: 'easy',
    question:
      'Which data structure strictly follows the LIFO (Last-In, First-Out) principle?',
    options: ['Queue', 'Stack', 'Binary Search Tree', 'Hash Table'],
    correctOptionIndex: 1,
    explanation:
      'A stack pushes and pops from the same top end, meaning the last element added is the first removed (LIFO).',
    timeLimitSeconds: 20,
  },
  {
    id: 'ds-easy-queue-fifo',
    category: 'DATA_STRUCTURES',
    topic: 'Queues',
    difficulty: 'easy',
    question:
      'Which data structure follows the FIFO (First-In, First-Out) principle?',
    options: ['Stack', 'Priority Queue', 'Queue', 'Min-Heap'],
    correctOptionIndex: 2,
    explanation:
      'A standard queue enqueues at the rear and dequeues from the front, preserving arrival order (FIFO).',
    timeLimitSeconds: 20,
  },
  {
    id: 'ds-easy-bst-inorder',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'easy',
    question:
      'Which traversal of a valid Binary Search Tree visits nodes in sorted ascending order?',
    options: ['Pre-order', 'In-order', 'Post-order', 'Level-order'],
    correctOptionIndex: 1,
    explanation:
      'In-order traversal visits Left subtree, Root, then Right subtree, producing ascending order in a valid BST.',
    timeLimitSeconds: 20,
  },
  {
    id: 'ds-med-min-heap-peek',
    category: 'DATA_STRUCTURES',
    topic: 'Heaps',
    difficulty: 'medium',
    question:
      'In a binary min-heap with n elements, what is the time complexity of peeking the minimum element?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 0,
    explanation:
      'The minimum element in a min-heap is always stored at the root (index 0), so peeking takes O(1) time.',
    timeLimitSeconds: 25,
  },
  {
    id: 'ds-med-bfs-queue',
    category: 'DATA_STRUCTURES',
    topic: 'Graph Traversal',
    difficulty: 'medium',
    question:
      'Which auxiliary data structure powers standard Breadth-First Search (BFS) level-order exploration?',
    options: ['LIFO Stack', 'FIFO Queue', 'Max-Heap', 'Disjoint Set'],
    correctOptionIndex: 1,
    explanation:
      'BFS enqueues newly discovered neighbors in a FIFO queue so closer vertices are always processed first.',
    timeLimitSeconds: 25,
  },
  {
    id: 'ds-hard-dsu-ackermann',
    category: 'DATA_STRUCTURES',
    topic: 'Disjoint Set Union',
    difficulty: 'hard',
    question:
      'With both path compression and union by rank, what is the amortized time per Disjoint Set Union operation?',
    options: ['O(alpha(n))', 'O(log n)', 'O(sqrt(n))', 'O(1) worst-case'],
    correctOptionIndex: 0,
    explanation:
      'Combining path compression and union by rank yields O(alpha(n)) amortized time, where alpha is the inverse Ackermann function.',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 3. DEBUGGING (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'debug-easy-loop-bounds',
    category: 'DEBUGGING',
    topic: 'Off-by-One Bug',
    difficulty: 'easy',
    question: 'Why does this function return `NaN` when summing `nums`?',
    codeSnippet: [
      'function sumArray(nums) {',
      '  let total = 0;',
      '  for (let i = 0; i <= nums.length; i++) total += nums[i];',
      '  return total;',
      '}',
    ].join('\n'),
    options: [
      '`total` should start at 1',
      '`i <= nums.length` reads `nums[nums.length]` (undefined)',
      'Loop must start at `i = 1`',
      '`i++` skips odd indices',
    ],
    correctOptionIndex: 1,
    explanation:
      'Valid indices are 0 to nums.length - 1; using <= accesses out-of-bounds undefined, turning total into NaN.',
    timeLimitSeconds: 20,
  },
  {
    id: 'debug-med-bsearch-infinite',
    category: 'DEBUGGING',
    topic: 'Binary Search Bug',
    difficulty: 'medium',
    question: 'What bug can cause an infinite loop in this binary search?',
    codeSnippet: [
      'while (lo <= hi) {',
      '  const mid = (lo + hi) >> 1;',
      '  if (arr[mid] === target) return mid;',
      '  if (arr[mid] < target) lo = mid; else hi = mid - 1;',
      '}',
    ].join('\n'),
    options: [
      '`lo = mid` fails to advance when `lo === mid`',
      '`hi = mid - 1` skips the target',
      '`while (lo <= hi)` should be `while (lo < hi)`',
      'Bit shift `>> 1` rounds up instead of down',
    ],
    correctOptionIndex: 0,
    explanation:
      'When arr[mid] < target and mid === lo, setting lo = mid leaves the interval unchanged forever; it must be lo = mid + 1.',
    timeLimitSeconds: 25,
  },
  {
    id: 'debug-hard-bfs-visited',
    category: 'DEBUGGING',
    topic: 'Graph BFS Bug',
    difficulty: 'hard',
    question: 'What bug causes duplicate vertices to enter the queue in dense graphs?',
    codeSnippet: [
      'while (q.length > 0) {',
      '  const u = q.shift(); seen.add(u);',
      '  for (const v of adj[u]) if (!seen.has(v)) q.push(v);',
      '}',
    ].join('\n'),
    options: [
      '`q.shift()` should be `q.pop()`',
      '`seen.add(u)` happens on dequeue instead of when pushing `v`',
      '`adj[u]` must be sorted first',
      '`while (q.length > 0)` stops one node early',
    ],
    correctOptionIndex: 1,
    explanation:
      'Marking a node visited only after popping allows multiple parents to enqueue the same neighbor before it is popped.',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 4. ALGORITHM TRACING (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'algo-easy-bsearch-mids',
    category: 'ALGORITHM_TRACING',
    topic: 'Binary Search Trace',
    difficulty: 'easy',
    question:
      'Searching for `20` in `[4, 8, 12, 16, 20, 24, 28]` with `mid = (lo + hi) >> 1`, which values are checked in order?',
    options: [
      '16 -> 24 -> 20',
      '16 -> 20',
      '12 -> 20',
      '20 -> 16 -> 24',
    ],
    correctOptionIndex: 0,
    explanation:
      'mid=3 checks 16 (<20 -> lo=4), mid=5 checks 24 (>20 -> hi=4), mid=4 finds 20.',
    timeLimitSeconds: 20,
  },
  {
    id: 'algo-med-bfs-order',
    category: 'ALGORITHM_TRACING',
    topic: 'BFS Traversal Trace',
    difficulty: 'medium',
    question:
      'Starting BFS at `A` with adjacency `A:[B,C], B:[D,E], C:[F]`, what is the exact visit order?',
    options: [
      'A -> B -> D -> E -> C -> F',
      'A -> B -> C -> D -> E -> F',
      'A -> C -> B -> F -> D -> E',
      'D -> E -> B -> F -> C -> A',
    ],
    correctOptionIndex: 1,
    explanation:
      'BFS visits level 0 (A), then level 1 (B, C), then level 2 neighbors in queue order (D, E, F).',
    timeLimitSeconds: 25,
  },
  {
    id: 'algo-med-dijkstra-edge',
    category: 'ALGORITHM_TRACING',
    topic: 'Shortest Paths',
    difficulty: 'medium',
    question:
      'Which graph algorithm greedily pops the closest unsettled vertex and relaxes outgoing edges when weights are non-negative?',
    options: [
      "Kruskal's algorithm",
      "Dijkstra's algorithm",
      'Depth-First Search',
      'Floyd-Warshall',
    ],
    correctOptionIndex: 1,
    explanation:
      "Dijkstra's algorithm settles the minimum-distance vertex next and relaxes its neighbors when all edge weights are >= 0.",
    timeLimitSeconds: 25,
  },
  {
    id: 'algo-hard-dp-coins',
    category: 'ALGORITHM_TRACING',
    topic: 'Dynamic Programming Trace',
    difficulty: 'hard',
    question:
      'Using Coin Change DP with coins `[1, 3, 4]` for target `6`, what minimum coin count does `dp[6]` converge to?',
    options: ['1', '2', '3', '4'],
    correctOptionIndex: 1,
    explanation:
      'Greedy picks 4+1+1 (3 coins), whereas DP evaluates dp[6] = min(dp[5]+1, dp[3]+1, dp[2]+1) = 2 (using 3 + 3).',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 5. TIME & SPACE COMPLEXITY (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'comp-easy-array-access',
    category: 'COMPLEXITY',
    topic: 'Arrays & Complexity',
    difficulty: 'easy',
    question:
      'What is the time complexity of accessing an element by index in a standard array?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 0,
    explanation:
      'Arrays store elements in contiguous memory, so any index offset is computed in constant O(1) time.',
    timeLimitSeconds: 20,
  },
  {
    id: 'comp-easy-binary-search',
    category: 'COMPLEXITY',
    topic: 'Searching Complexity',
    difficulty: 'easy',
    question:
      'What is the worst-case time complexity of binary search on a sorted array of n elements?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)'],
    correctOptionIndex: 1,
    explanation:
      'Each comparison halves the remaining search interval, taking at most O(log n) steps.',
    timeLimitSeconds: 20,
  },
  {
    id: 'comp-med-merge-sort',
    category: 'COMPLEXITY',
    topic: 'Sorting Time & Space',
    difficulty: 'medium',
    question:
      'What are the worst-case time and auxiliary space complexities of standard array Merge Sort?',
    options: [
      'O(n log n) time, O(1) space',
      'O(n log n) time, O(n) space',
      'O(n^2) time, O(log n) space',
      'O(n) time, O(n) space',
    ],
    correctOptionIndex: 1,
    explanation:
      'Merge Sort takes O(n log n) time across log n merge levels and allocates O(n) auxiliary space for merging.',
    timeLimitSeconds: 25,
  },
  {
    id: 'comp-hard-kahns-topo',
    category: 'COMPLEXITY',
    topic: 'Graph Complexity',
    difficulty: 'hard',
    question:
      "In a DAG with V vertices and E edges using an adjacency list, what are the time and space complexities of Kahn's topological sort?",
    options: [
      'O(V + E) time, O(V) auxiliary space',
      'O(V * E) time, O(1) auxiliary space',
      'O(V^2) time, O(E) auxiliary space',
      'O(E log V) time, O(V + E) auxiliary space',
    ],
    correctOptionIndex: 0,
    explanation:
      'Each vertex is enqueued once and each edge decrements an in-degree once in O(V + E) time using O(V) space for in-degrees and the queue.',
    timeLimitSeconds: 30,
  },
  {
    id: 'comp-hard-lis-nlogn',
    category: 'COMPLEXITY',
    topic: 'DP Complexity',
    difficulty: 'hard',
    question:
      'What is the optimal time complexity to compute the length of the Longest Increasing Subsequence (LIS) of an array of size n?',
    options: ['O(n)', 'O(n log n)', 'O(n^2)', 'O(2^n)'],
    correctOptionIndex: 1,
    explanation:
      'Maintaining minimal tail values for each subsequence length using binary search computes the LIS length in O(n log n) time.',
    timeLimitSeconds: 30,
  },
];
