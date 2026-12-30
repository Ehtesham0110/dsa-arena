import type { PuzzleDefinition } from '@dsa-arena/shared';

/**
 * ALGORITHM_TRACING puzzles for the server-private Online 1v1 pool.
 * Distribution: 10 Easy, 12 Medium, 8 Hard (30 total).
 */
export const ALGORITHM_TRACING_ONLINE_PUZZLES: readonly PuzzleDefinition[] = [
  // -------------------------------------------------------------------------
  // EASY (10)
  // -------------------------------------------------------------------------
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
    id: 'srv-algo-easy-topo-first',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
    difficulty: 'easy',
    question:
      'In a directed acyclic graph with edges `A -> B`, `A -> C`, `B -> D`, `C -> D`, which vertex MUST appear FIRST in every valid topological ordering?',
    options: ['A', 'B', 'C', 'D'],
    correctOptionIndex: 0,
    explanation:
      'Only vertex A has in-degree 0; both B and C depend on A, and D depends on both B and C.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-algo-easy-edit-dist-small',
    category: 'ALGORITHM_TRACING',
    topic: 'Dynamic Programming',
    difficulty: 'easy',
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
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-algo-easy-bubble-pass1',
    category: 'ALGORITHM_TRACING',
    topic: 'Sorting',
    difficulty: 'easy',
    question:
      'During ascending Bubble Sort on `[15, 8, 22, 4, 11]`, what is the array immediately after completing the first full pass (`i = 0`)?',
    options: [
      '[8, 15, 22, 4, 11]',
      '[8, 15, 4, 11, 22]',
      '[4, 8, 15, 11, 22]',
      '[8, 4, 15, 11, 22]',
    ],
    correctOptionIndex: 1,
    explanation:
      'Swapping adjacent inversions left-to-right moves 15 past 8, then bubbles 22 past 4 and 11 to the end: [8, 15, 4, 11, 22].',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-algo-easy-kadane',
    category: 'ALGORITHM_TRACING',
    topic: 'Arrays',
    difficulty: 'easy',
    question:
      'Using Kadane\'s algorithm on `[-3, 5, -1, 4, -8]`, what is the maximum contiguous subarray sum?',
    options: ['5', '9', '8', '7'],
    correctOptionIndex: 2,
    explanation:
      'Running best sums are -3, 5, 4, 8, 0; the subarray [5, -1, 4] achieves maximum sum 8.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-algo-easy-move-zeroes',
    category: 'ALGORITHM_TRACING',
    topic: 'Two Pointers',
    difficulty: 'easy',
    question:
      'Moving all zeroes to the end while preserving relative order of non-zero elements on `[0, 4, 0, 3, 1]`, what array results?',
    options: [
      '[1, 3, 4, 0, 0]',
      '[4, 1, 3, 0, 0]',
      '[0, 0, 4, 3, 1]',
      '[4, 3, 1, 0, 0]',
    ],
    correctOptionIndex: 3,
    explanation:
      'The write pointer copies 4, 3, and 1 sequentially to indices 0..2 and fills remaining indices 3..4 with zeroes.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-algo-easy-rle-string',
    category: 'ALGORITHM_TRACING',
    topic: 'Strings',
    difficulty: 'easy',
    question:
      'Applying run-length encoding (`char + count`) to `"aaabbc"`, what output string is produced?',
    options: ['"a3b2c1"', '"3a2b1c"', '"a3b2c0"', '"abc321"'],
    correctOptionIndex: 0,
    explanation:
      'Runs are three "a"s, two "b"s, and one "c", producing "a3b2c1".',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-algo-easy-bfs-tree-level',
    category: 'ALGORITHM_TRACING',
    topic: 'Trees',
    difficulty: 'easy',
    question:
      'In level-order (BFS) traversal of binary tree `10 -> (L: 4 -> (L: 1), R: 18 -> (L: 12, R: 20))`, what is the exact visit order?',
    options: [
      '10, 4, 1, 18, 12, 20',
      '10, 4, 18, 1, 12, 20',
      '1, 4, 10, 12, 18, 20',
      '10, 18, 4, 20, 12, 1',
    ],
    correctOptionIndex: 1,
    explanation:
      'Depth 0 visits 10; depth 1 visits 4, 18 left-to-right; depth 2 visits 1, 12, 20.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-algo-easy-greedy-intervals',
    category: 'ALGORITHM_TRACING',
    topic: 'Greedy Algorithms',
    difficulty: 'easy',
    question:
      'Selecting maximum non-overlapping intervals from `[[1, 4], [2, 3], [3, 6], [5, 7]]` (touching endpoints allowed), how many can be scheduled?',
    options: ['1', '3', '2', '4'],
    correctOptionIndex: 2,
    explanation:
      'Sorted by end time: [2, 3] is chosen first, [3, 6] second (starts at 3 >= 3), and [5, 7] overlaps [3, 6], leaving 2 intervals (or [2, 3] + [5, 7] = 2).',
    timeLimitSeconds: 20,
  },

  // -------------------------------------------------------------------------
  // MEDIUM (12)
  // -------------------------------------------------------------------------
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
    id: 'srv-algo-med-bellman-neg',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
    difficulty: 'medium',
    question:
      'How many edge-relaxation passes does Bellman-Ford perform before checking for negative-weight cycles on a V-vertex graph?',
    options: ['V - 1 passes', 'V + 1 passes', 'E passes', 'log V passes'],
    correctOptionIndex: 0,
    explanation:
      'Any shortest simple path has at most V - 1 edges; V - 1 relaxation rounds settle all distances unless a V-th pass still improves one.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-kruskal-mst',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
    difficulty: 'medium',
    question:
      'Running Kruskal\'s MST algorithm on undirected edges `A-C(1), B-C(2), C-D(3), A-B(4), B-D(5)`, what is the total MST weight?',
    options: ['7', '6', '8', '9'],
    correctOptionIndex: 1,
    explanation:
      'Accepts A-C(1) and B-C(2), then C-D(3) connects all 4 vertices; A-B(4) and B-D(5) form cycles and are skipped, giving weight 1 + 2 + 3 = 6.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-kahn-steps',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
    difficulty: 'medium',
    question:
      'In Kahn\'s algorithm on edges `0->2, 1->2, 2->3, 1->4, 4->3`, which nodes reach in-degree `0` immediately after popping `0` AND `1`?',
    options: ['`2` and `3`', '`3` and `4`', '`2` and `4`', 'Only `2`'],
    correctOptionIndex: 2,
    explanation:
      'Node 2 had in-degree 2 (from 0 and 1) and node 4 had in-degree 1 (from 1), so popping 0 and 1 unlocks both 2 and 4 while 3 still awaits 2 and 4.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-counting-sort',
    category: 'ALGORITHM_TRACING',
    topic: 'Sorting',
    difficulty: 'medium',
    question:
      'In stable Counting Sort on `[2, 0, 2, 1, 3]`, what is the cumulative prefix-count array `pref` over keys `0..3`?',
    options: ['[1, 1, 2, 1]', '[0, 1, 2, 4]', '[1, 3, 4, 5]', '[1, 2, 4, 5]'],
    correctOptionIndex: 3,
    explanation:
      'Key counts for 0..3 are [1, 1, 2, 1], whose inclusive prefix sums are [1, 2, 4, 5] (placing 2s at indices 2 and 3).',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-upper-bound',
    category: 'ALGORITHM_TRACING',
    topic: 'Searching',
    difficulty: 'medium',
    question:
      'In `[1, 3, 5, 5, 5, 8]`, what 0-based index does `upperBound(arr, 5)` (first index with value strictly `> 5`) return?',
    options: ['5', '4', '2', '6'],
    correctOptionIndex: 0,
    explanation:
      'Indices 2..4 all equal 5; index 5 holds 8, which is the earliest value strictly greater than 5.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-knapsack-vs-greedy',
    category: 'ALGORITHM_TRACING',
    topic: 'Dynamic Programming',
    difficulty: 'medium',
    question:
      'For 0/1 Knapsack with capacity `4` and items `(wt=1, val=15), (wt=3, val=20), (wt=4, val=30)`, what maximum value does `dp[4]` reach?',
    options: ['30', '35', '45', '20'],
    correctOptionIndex: 1,
    explanation:
      'Choosing (wt=1, val=15) and (wt=3, val=20) uses weight 4 for total value 35, beating the single weight-4 item worth 30.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-lis-length',
    category: 'ALGORITHM_TRACING',
    topic: 'Dynamic Programming',
    difficulty: 'medium',
    question:
      'What is the length of the Longest Strictly Increasing Subsequence (LIS) of `[10, 9, 2, 5, 3, 7, 101, 18]`?',
    options: ['3', '5', '4', '6'],
    correctOptionIndex: 2,
    explanation:
      'Subsequences such as [2, 3, 7, 101] or [2, 5, 7, 18] have length 4, and no strictly increasing subsequence reaches length 5.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-huffman-cost',
    category: 'ALGORITHM_TRACING',
    topic: 'Greedy Algorithms',
    difficulty: 'medium',
    question:
      'When Huffman coding merges symbol frequencies `[2, 3, 4, 6]` greedily, what is the total combined merge cost (sum of internal node weights)?',
    options: ['25', '31', '27', '29'],
    correctOptionIndex: 3,
    explanation:
      'Merges: 2+3=5 (heap [4,5,6]), 4+5=9 (heap [6,9]), 6+9=15; total internal cost is 5 + 9 + 15 = 29.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-backtrack-parens',
    category: 'ALGORITHM_TRACING',
    topic: 'Backtracking',
    difficulty: 'medium',
    question:
      'How many distinct well-formed parentheses strings does backtracking generate for `n = 3` pairs?',
    options: ['5', '4', '6', '8'],
    correctOptionIndex: 0,
    explanation:
      'The 3rd Catalan number is C_3 = (2*3)! / (4! * 3!) = 5: "((()))", "(()())", "(())()", "()(())", "()()()".',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-heap-insert',
    category: 'ALGORITHM_TRACING',
    topic: 'Heaps',
    difficulty: 'medium',
    question:
      'Inserting `12` into max-heap array `[15, 10, 8, 4, 6]` and sifting up, what array state results?',
    options: [
      '[15, 12, 8, 4, 6, 10]',
      '[15, 10, 12, 4, 6, 8]',
      '[15, 10, 8, 4, 6, 12]',
      '[12, 15, 10, 8, 4, 6]',
    ],
    correctOptionIndex: 1,
    explanation:
      '12 appends at index 5 (child of index 2 = 8), swaps with 8 to reach index 2, and stops because parent index 0 (15) >= 12.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-algo-med-floyd-cycle-entry',
    category: 'ALGORITHM_TRACING',
    topic: 'Linked Lists',
    difficulty: 'medium',
    question:
      'In Floyd\'s cycle-entry algorithm, once `slow` and `fast` first collide inside a cycle, what step locates the exact cycle start node?',
    options: [
      'Advance `fast` by 2 and `slow` by 1 until they meet again',
      'Count remaining nodes after resetting `fast` to `null`',
      'Reset one pointer to `head` and advance BOTH pointers by 1 step at a time until they meet',
      'Move `slow` backward by `fast - slow` steps',
    ],
    correctOptionIndex: 2,
    explanation:
      'Distance from `head` to cycle entry equals distance from meeting point to entry modulo cycle length, so equal 1-step walks meet at the entry.',
    timeLimitSeconds: 25,
  },

  // -------------------------------------------------------------------------
  // HARD (8)
  // -------------------------------------------------------------------------
  {
    id: 'srv-algo-hard-dijkstra-relax',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
    difficulty: 'hard',
    question:
      'Running Dijkstra from `S` on `S->A(2), S->B(5), A->B(1), A->C(6), B->C(2), C->D(3)`, what are the shortest distances `[dist[B], dist[C], dist[D]]`?',
    options: ['[3, 5, 8]', '[5, 7, 10]', '[3, 8, 11]', '[4, 6, 9]'],
    correctOptionIndex: 0,
    explanation:
      'A settles at 2 and relaxes B to 2+1=3 (and C to 8); B settles at 3 and improves C to 3+2=5; C settles at 5 and sets D=8.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-algo-hard-floyd-warshall',
    category: 'ALGORITHM_TRACING',
    topic: 'Graphs',
    difficulty: 'hard',
    question:
      'In Floyd-Warshall with `dist[0][1]=3, dist[1][2]=4, dist[2][0]=-8`, what happens to diagonal entry `dist[0][0]` across outer iterations `k = 0, 1, 2`?',
    options: [
      '`dist[0][0]` stays `0` through `k = 1`, then drops to `-1` at `k = 2`',
      '`dist[0][0]` drops to `-1` immediately at `k = 0`',
      '`dist[0][0]` drops to `-1` at `k = 1` before `k = 2` runs',
      '`dist[0][0]` stays `0` for all `k` because diagonal weights start at `0`',
    ],
    correctOptionIndex: 0,
    explanation:
      'At k=1, dist[0][2] relaxes to 3+4=7; at k=2, dist[0][0] relaxes via 0->2->0 to 7 + (-8) = -1, exposing the negative cycle.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-algo-hard-mcm-cost',
    category: 'ALGORITHM_TRACING',
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question:
      'For Matrix Chain Multiplication with dimensions `[10, 20, 30, 40]` (`A1: 10x20, A2: 20x30, A3: 30x40`), what is the minimum scalar multiplications?',
    options: ['32,000', '18,000', '24,000', '12,000'],
    correctOptionIndex: 1,
    explanation:
      '`(A1 * A2) * A3` costs 10*20*30 + 10*30*40 = 6,000 + 12,000 = 18,000, whereas `A1 * (A2 * A3)` costs 24,000 + 8,000 = 32,000.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-algo-hard-lps-palindrome',
    category: 'ALGORITHM_TRACING',
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question:
      'What is the length of the Longest Palindromic Subsequence (not necessarily contiguous) of `"agbdba"`?',
    options: ['3', '4', '5', '6'],
    correctOptionIndex: 2,
    explanation:
      'Skipping "g" (or "d") yields palindromic subsequence "abdba" of length 5.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-algo-hard-greedy-candy',
    category: 'ALGORITHM_TRACING',
    topic: 'Greedy Algorithms',
    difficulty: 'hard',
    question:
      'With two-pass greedy Candy distribution (each child >= 1, higher rating gets more than neighbors) on `[1, 2, 87, 87, 87, 2, 1]`, what total candies are needed?',
    options: ['15', '11', '17', '13'],
    correctOptionIndex: 3,
    explanation:
      'Left-to-right gives [1, 2, 3, 1, 1, 1, 1]; right-to-left raises suffix to [1, 2, 3, 1, 3, 2, 1], summing to 13.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-algo-hard-backtrack-4queens',
    category: 'ALGORITHM_TRACING',
    topic: 'Backtracking',
    difficulty: 'hard',
    question:
      'In 4-Queens backtracking on rows `0..3` (0-indexed), after placing the first queen at `(0, 1)`, what is the ONLY valid column sequence for rows `1, 2, 3`?',
    options: ['`3, 0, 2`', '`2, 0, 3`', '`3, 2, 0`', '`0, 3, 2`'],
    correctOptionIndex: 0,
    explanation:
      '(0,1) blocks cols/diags leaving only (1,3) on row 1; then only (2,0) survives on row 2, forcing (3,2) on row 3.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-algo-hard-median-two-sorted',
    category: 'ALGORITHM_TRACING',
    topic: 'Searching',
    difficulty: 'hard',
    question:
      'Partitioning `A = [1, 3, 8, 9, 15]` and `B = [7, 11, 18, 19, 21, 25]` at `i = 4` (4 left from `A`) and `j = 2` (2 left from `B`), why is this the valid median cut?',
    options: [
      '`max(leftA, leftB) = 11` exceeds both right partitions',
      '`maxLeftA (9) <= minRightB (18)` AND `maxLeftB (11) <= minRightA (15)`, giving median `11`',
      '`i + j = 6` equals the smaller array\'s length + 1',
      'Both `minRightA` and `minRightB` are strictly less than `15`',
    ],
    correctOptionIndex: 1,
    explanation:
      'All 6 left elements {1,3,8,9,7,11} <= all 5 right elements {15,18,19,21,25}, so for odd total 11 the median is max(9, 11) = 11.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-algo-hard-inversions-count',
    category: 'ALGORITHM_TRACING',
    topic: 'Sorting',
    difficulty: 'hard',
    question:
      'How many total inversions `(i < j with a[i] > a[j])` exist in `[5, 3, 2, 4, 1]`?',
    options: ['6', '7', '8', '9'],
    correctOptionIndex: 2,
    explanation:
      '5 forms 4 inversions (with 3,2,4,1), 3 forms 2 (with 2,1), 2 forms 1 (with 1), and 4 forms 1 (with 1): 4 + 2 + 1 + 1 = 8.',
    timeLimitSeconds: 30,
  },
];
