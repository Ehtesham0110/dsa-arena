import type { PuzzleDefinition } from '@dsa-arena/shared';

/**
 * Offline AI Mode / Local practice DSA puzzle bank bundled strictly for client-side
 * non-online modes (`AUTO_RIVAL` / preserved `LOCAL_HUMAN`).
 *
 * Online 1v1 matches must NEVER use this array; they use the separate server-private
 * pool in `apps/server/src/puzzles/onlinePuzzlePool.ts`.
 */
export const OFFLINE_AI_PUZZLES: readonly PuzzleDefinition[] = [
  // =========================================================================
  // 1. CODE TRACING (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'trace-easy-loop',
    category: 'CODE_TRACING',
    topic: 'Loops & Conditionals',
    difficulty: 'easy',
    question: 'What value does `sum` hold after this loop finishes?',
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
    topic: 'Stacks and Queues',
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
  {
    id: 'trace-hard-subset-dp',
    category: 'CODE_TRACING',
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question: 'What value does `dp[4]` hold after all outer iterations finish?',
    codeSnippet: [
      'const dp = [1, 0, 0, 0, 0];',
      'for (const w of [1, 2, 2, 3]) {',
      '  for (let s = 4; s >= w; s--) dp[s] += dp[s - w];',
      '}',
    ].join('\n'),
    options: ['1', '2', '3', '4'],
    correctOptionIndex: 1,
    explanation:
      'Each element is used at most once because s counts down; subsets {1, 3} and {2, 2} sum to 4, so dp[4] = 2.',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 2. DATA STRUCTURES (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'ds-easy-stack-lifo',
    category: 'DATA_STRUCTURES',
    topic: 'Stacks and Queues',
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
    topic: 'Stacks and Queues',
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
    topic: 'Stacks and Queues',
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
  {
    id: 'ds-hard-heap-build',
    category: 'DATA_STRUCTURES',
    topic: 'Heaps',
    difficulty: 'hard',
    question:
      "Using bottom-up heapify (Floyd's algorithm) on an array of n elements, what is the tight worst-case time complexity to build a binary heap?",
    options: ['O(n)', 'O(n log n)', 'O(log n)', 'O(n^2)'],
    correctOptionIndex: 0,
    explanation:
      'Bottom-up heapify sifts down from index floor(n/2) - 1 upward; most subtrees have constant height, summing tightly to O(n).',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 3. DEBUGGING (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'debug-easy-loop-bounds',
    category: 'DEBUGGING',
    topic: 'Arrays',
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
    id: 'debug-easy-reverse-twice',
    category: 'DEBUGGING',
    topic: 'Arrays',
    difficulty: 'easy',
    question: 'Why does `reverseInPlace` leave `arr` unchanged?',
    codeSnippet: [
      'function reverseInPlace(arr) {',
      '  for (let i = 0; i < arr.length; i++) {',
      '    const j = arr.length - 1 - i;',
      '    [arr[i], arr[j]] = [arr[j], arr[i]];',
      '  }',
      '}',
    ].join('\n'),
    options: [
      'Iterating to `arr.length` swaps every mirror pair twice',
      '`j` misses index 0 on even lengths',
      'Destructuring reverses only the middle element',
      'Loop must increment `i` by 2 each step',
    ],
    correctOptionIndex: 0,
    explanation:
      'Continuing past arr.length / 2 swaps each mirrored pair a second time, restoring the original order.',
    timeLimitSeconds: 20,
  },
  {
    id: 'debug-med-bsearch-infinite',
    category: 'DEBUGGING',
    topic: 'Searching',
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
    id: 'debug-med-cycle-init',
    category: 'DEBUGGING',
    topic: 'Linked Lists',
    difficulty: 'medium',
    question: 'Why does this cycle check immediately return `true` on any list of 2+ nodes?',
    codeSnippet: [
      'let slow = head, fast = head;',
      'while (fast && fast.next) {',
      '  if (slow === fast) return true;',
      '  slow = slow.next; fast = fast.next.next;',
      '}',
    ].join('\n'),
    options: [
      '`fast` moves one step too few per iteration',
      '`slow === fast` runs before advancing, while both point to `head`',
      '`while (fast && fast.next)` stops early on acyclic lists',
      '`head` cannot contain cycles of even length',
    ],
    correctOptionIndex: 1,
    explanation:
      'Both pointers start at head, so checking slow === fast before moving them triggers a false positive on iteration 1.',
    timeLimitSeconds: 25,
  },
  {
    id: 'debug-hard-bfs-visited',
    category: 'DEBUGGING',
    topic: 'Graphs',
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
  {
    id: 'debug-hard-knapsack-order',
    category: 'DEBUGGING',
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question: 'What bug breaks this 0/1 Knapsack solver using a 1D `dp` array?',
    codeSnippet: [
      'for (let i = 0; i < w.length; i++) {',
      '  for (let c = w[i]; c <= cap; c++) {',
      '    dp[c] = Math.max(dp[c], dp[c - w[i]] + v[i]);',
      '  }',
      '}',
    ].join('\n'),
    options: [
      '`dp` must start filled with Infinity',
      'Looping `c` upward lets item `i` be chosen multiple times',
      '`c <= cap` reads past the end of `dp`',
      'Weights `w` must be processed in descending order',
    ],
    correctOptionIndex: 1,
    explanation:
      'In 0/1 Knapsack with 1D dp, capacity c must iterate downward from cap to w[i] so dp[c - w[i]] reflects previous items only.',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 4. ALGORITHM TRACING (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'algo-easy-bsearch-mids',
    category: 'ALGORITHM_TRACING',
    topic: 'Searching',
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
    id: 'algo-easy-insertion-pass',
    category: 'ALGORITHM_TRACING',
    topic: 'Sorting',
    difficulty: 'easy',
    question:
      'During ascending Insertion Sort on `[5, 2, 4, 1]`, what is the array immediately after inserting `4`?',
    options: ['[2, 4, 5, 1]', '[2, 5, 4, 1]', '[1, 2, 4, 5]', '[4, 5, 2, 1]'],
    correctOptionIndex: 0,
    explanation:
      'After sorting index 1 ([2, 5, 4, 1]), inserting 4 into the sorted prefix yields [2, 4, 5, 1].',
    timeLimitSeconds: 20,
  },
  {
    id: 'algo-med-bfs-order',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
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
    topic: 'Graphs',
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
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question:
      'Using Coin Change DP with coins `[1, 3, 4]` for target `6`, what minimum coin count does `dp[6]` converge to?',
    options: ['1', '2', '3', '4'],
    correctOptionIndex: 1,
    explanation:
      'Greedy picks 4+1+1 (3 coins), whereas DP evaluates dp[6] = min(dp[5]+1, dp[3]+1, dp[2]+1) = 2 (using 3 + 3).',
    timeLimitSeconds: 30,
  },
  {
    id: 'algo-hard-dijkstra-order',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
    difficulty: 'hard',
    question:
      "Starting Dijkstra's algorithm at `S` with edges `S->A(4), S->B(1), B->A(2), A->T(1), B->T(5)`, in what order are vertices settled?",
    options: [
      'S -> B -> A -> T',
      'S -> A -> B -> T',
      'S -> B -> T -> A',
      'S -> A -> T -> B',
    ],
    correctOptionIndex: 0,
    explanation:
      'S settles at distance 0, B at 1 (relaxing A to 3 and T to 6), A at 3 (relaxing T to 4), and T at 4.',
    timeLimitSeconds: 30,
  },

  // =========================================================================
  // 5. TIME & SPACE COMPLEXITY (Easy / Medium / Hard)
  // =========================================================================
  {
    id: 'comp-easy-array-access',
    category: 'COMPLEXITY',
    topic: 'Time Complexity',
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
    topic: 'Time Complexity',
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
    topic: 'Sorting',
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
    id: 'comp-med-quicksort-worst',
    category: 'COMPLEXITY',
    topic: 'Sorting',
    difficulty: 'medium',
    question:
      'With a naive last-element pivot on an already sorted array of n elements, what is Quicksort worst-case time complexity?',
    options: ['O(n log n)', 'O(n^2)', 'O(n)', 'O(log n)'],
    correctOptionIndex: 1,
    explanation:
      'Choosing the largest element repeatedly creates partitions of size n - 1 and 0, resulting in O(n^2) comparisons.',
    timeLimitSeconds: 25,
  },
  {
    id: 'comp-hard-kahns-topo',
    category: 'COMPLEXITY',
    topic: 'Space Complexity',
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
    topic: 'Dynamic Programming',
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
