import type { PuzzleDefinition } from '@dsa-arena/shared';

/**
 * COMPLEXITY puzzles for the server-private Online 1v1 pool.
 * Distribution: 10 Easy, 12 Medium, 8 Hard (30 total).
 */
export const COMPLEXITY_ONLINE_PUZZLES: readonly PuzzleDefinition[] = [
  // -------------------------------------------------------------------------
  // EASY (10)
  // -------------------------------------------------------------------------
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
      'What is the worst-case call-stack auxiliary space of recursive DFS on a skewed binary tree of `n` nodes?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 2,
    explanation:
      'A completely skewed tree degrades into a chain of height n - 1, placing up to O(n) stack frames concurrently.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-easy-adj-matrix',
    category: 'COMPLEXITY',
    topic: 'Space Complexity',
    difficulty: 'easy',
    question:
      'What space complexity is required to store an unweighted directed graph of V vertices and E edges as an adjacency matrix?',
    options: ['O(V + E)', 'O(V^2)', 'O(E log V)', 'O(V * E)'],
    correctOptionIndex: 1,
    explanation:
      'An adjacency matrix allocates a V x V grid regardless of how sparse E is, taking Theta(V^2) space.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-easy-array-prepend',
    category: 'COMPLEXITY',
    topic: 'Arrays',
    difficulty: 'easy',
    question:
      'What is the worst-case time complexity of inserting a new element at index `0` of an `n`-element dynamic array?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 2,
    explanation:
      'Every existing element at indices `0 .. n - 1` must shift right by one slot, taking Theta(n) time.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-easy-linked-stack',
    category: 'COMPLEXITY',
    topic: 'Stacks and Queues',
    difficulty: 'easy',
    question:
      'On a singly linked stack with a `head` pointer, what is the worst-case time complexity of `push` and `pop`?',
    options: ['O(n) each', 'O(log n) each', 'O(1) amortized, O(n) worst-case', 'O(1) worst-case each'],
    correctOptionIndex: 3,
    explanation:
      'Both `push` and `pop` update only the `head` pointer without resizing or traversal, taking strict O(1) time.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-easy-bsearch-space',
    category: 'COMPLEXITY',
    topic: 'Searching',
    difficulty: 'easy',
    question:
      'What is the auxiliary space complexity of iterative binary search on an `n`-element sorted array?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 0,
    explanation:
      'Iterative binary search tracks only a constant set of scalar indices (`l`, `r`, `mid`), requiring O(1) extra space.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-easy-insertion-best',
    category: 'COMPLEXITY',
    topic: 'Sorting',
    difficulty: 'easy',
    question:
      'What is the best-case time complexity of standard Insertion Sort on an already sorted `n`-element array?',
    options: ['O(1)', 'O(n)', 'O(n log n)', 'O(n^2)'],
    correctOptionIndex: 1,
    explanation:
      'Each element compares once against its immediate predecessor and never enters the inner shift loop, finishing in O(n) time.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-easy-hash-distinct',
    category: 'COMPLEXITY',
    topic: 'Hashing',
    difficulty: 'easy',
    question:
      'What is the expected total time complexity to count distinct integers in an array of length `n` using a hash set?',
    options: ['O(log n)', 'O(n log n)', 'O(n)', 'O(n^2)'],
    correctOptionIndex: 2,
    explanation:
      'Performing n hash-set insertions/lookups at O(1) expected time each takes O(n) total expected time.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-easy-linked-search',
    category: 'COMPLEXITY',
    topic: 'Linked Lists',
    difficulty: 'easy',
    question:
      'What is the worst-case time complexity of searching for a target value in an unsorted `n`-node singly linked list?',
    options: ['O(1)', 'O(log n)', 'O(n log n)', 'O(n)'],
    correctOptionIndex: 3,
    explanation:
      'Without random indexing, binary search does not apply; finding an absent or tail value visits all n nodes in O(n).',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-comp-easy-bfs-tree-space',
    category: 'COMPLEXITY',
    topic: 'Trees',
    difficulty: 'easy',
    question:
      'What is the worst-case auxiliary queue space of level-order BFS on a complete binary tree of `n` nodes?',
    options: ['O(n)', 'O(log n)', 'O(1)', 'O(n log n)'],
    correctOptionIndex: 0,
    explanation:
      'The bottom level of a complete binary tree holds up to ceil(n / 2) nodes simultaneously in the BFS queue -> O(n) space.',
    timeLimitSeconds: 20,
  },

  // -------------------------------------------------------------------------
  // MEDIUM (12)
  // -------------------------------------------------------------------------
  {
    id: 'srv-comp-med-two-sum-hash',
    category: 'COMPLEXITY',
    topic: 'Hashing',
    difficulty: 'medium',
    question:
      'Solving Two-Sum on an unsorted array of `n` numbers using a hash map trades extra memory for what average time and auxiliary space complexities?',
    options: [
      'O(n) time, O(n) space',
      'O(n log n) time, O(1) space',
      'O(n^2) time, O(1) space',
      'O(log n) time, O(n) space',
    ],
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
    id: 'srv-comp-med-anagram-fixed-alpha',
    category: 'COMPLEXITY',
    topic: 'Strings',
    difficulty: 'medium',
    question:
      'Checking whether two lowercase ASCII strings of length `n` are anagrams using a fixed 26-slot frequency array takes what time and space?',
    options: [
      'O(n log n) time, O(n) space',
      'O(n) time, O(1) space',
      'O(n) time, O(n) space',
      'O(1) time, O(1) space',
    ],
    correctOptionIndex: 1,
    explanation:
      'Counting characters scans both strings in O(n) time while the 26-element array is constant O(1) space regardless of n.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-naive-fib',
    category: 'COMPLEXITY',
    topic: 'Recursion',
    difficulty: 'medium',
    question:
      'What is the tightest asymptotic upper bound among these choices for un-memoized `fib(n) = fib(n - 1) + fib(n - 2)`?',
    options: ['O(n)', 'O(n^2)', 'O(2^n)', 'O(n!)'],
    correctOptionIndex: 2,
    explanation:
      'Each non-base call spawns two recursive calls down depth n without caching, producing exponential O(2^n) calls (~1.618^n).',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-master-nlogn',
    category: 'COMPLEXITY',
    topic: 'Recursion',
    difficulty: 'medium',
    question:
      'Which closed-form bound solves the divide-and-conquer recurrence `T(n) = 2 * T(n / 2) + O(n)`?',
    options: ['Theta(n)', 'Theta(log n)', 'Theta(n^2)', 'Theta(n log n)'],
    correctOptionIndex: 3,
    explanation:
      'By Master Theorem Case 2, work per level is O(n) across O(log n) recursion levels -> Theta(n log n).',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-master-2half-const',
    category: 'COMPLEXITY',
    topic: 'Trees',
    difficulty: 'medium',
    question:
      'What is the solution to the recurrence `T(n) = 2 * T(n / 2) + O(1)` (e.g., visiting every node in a balanced tree doing O(1) work per node)?',
    options: ['Theta(n)', 'Theta(log n)', 'Theta(n log n)', 'Theta(n^2)'],
    correctOptionIndex: 0,
    explanation:
      'Because the leaf count n^(log2 2) = n dominates O(1) work at the root (Master Theorem Case 1), total work is Theta(n).',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-sliding-window-nested',
    category: 'COMPLEXITY',
    topic: 'Two Pointers',
    difficulty: 'medium',
    question:
      'Why does `for (r = 0..n-1) { while (sum > K) sum -= a[l++]; }` run in O(n) time despite the nested `while` loop?',
    options: [
      'The inner `while` loop executes at most once per `r` step',
      'Both `l` and `r` only move forward, so `l` increments at most `n` times in total across all iterations',
      'Subarray sums reset whenever `sum > K`, halving the array',
      'Binary search skips invalid elements inside the `while` loop',
    ],
    correctOptionIndex: 1,
    explanation:
      'Total work equals iterations of `r` (n) plus total increments of monotonic pointer `l` (at most n), yielding O(n) amortized.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-kruskal-time',
    category: 'COMPLEXITY',
    topic: 'Greedy Algorithms',
    difficulty: 'medium',
    question:
      'Using edge sorting and path-compressed DSU on a graph with `V` vertices and `E` edges, what dominates Kruskal\'s time complexity?',
    options: ['O(V + E)', 'O(V^2 log E)', 'O(E log E)', 'O(V * E)'],
    correctOptionIndex: 2,
    explanation:
      'Sorting all E edges takes O(E log E), while E DSU operations run in O(E * alpha(V)), making O(E log E) (equivalently O(E log V)) dominant.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-bfs-adj-list',
    category: 'COMPLEXITY',
    topic: 'Graphs',
    difficulty: 'medium',
    question:
      'What are the worst-case time and auxiliary space complexities of BFS on an adjacency-list graph with `V` vertices and `E` edges?',
    options: [
      'O(V^2) time, O(V) space',
      'O(E log V) time, O(E) space',
      'O(V * E) time, O(V + E) space',
      'O(V + E) time, O(V) space',
    ],
    correctOptionIndex: 3,
    explanation:
      'Each vertex enters the queue at most once and each edge is scanned once (twice if undirected) in O(V + E) time using O(V) visited/queue space.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-merge-k-lists',
    category: 'COMPLEXITY',
    topic: 'Heaps',
    difficulty: 'medium',
    question:
      'Merging `k` sorted linked lists containing `N` total nodes with a min-heap of the `k` current heads runs in what time?',
    options: ['O(N log k)', 'O(N * k)', 'O(k log N)', 'O(N log N)'],
    correctOptionIndex: 0,
    explanation:
      'Each of the N output nodes is extracted and replaced in a heap of size <= k in O(log k) time -> O(N log k).',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-lcs-2d',
    category: 'COMPLEXITY',
    topic: 'Dynamic Programming',
    difficulty: 'medium',
    question:
      'Computing Longest Common Subsequence using a full 2D `dp` table on strings of lengths `m` and `n` takes what time and space?',
    options: [
      'O(m + n) time, O(m * n) space',
      'O(m * n) time, O(m * n) space',
      'O(2^(m+n)) time, O(m + n) space',
      'O(m * n log n) time, O(min(m, n)) space',
    ],
    correctOptionIndex: 1,
    explanation:
      'Filling the (m + 1) x (n + 1) grid with O(1) transitions per cell requires O(m * n) time and O(m * n) space.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-comp-med-backtrack-subsets',
    category: 'COMPLEXITY',
    topic: 'Backtracking',
    difficulty: 'medium',
    question:
      'What is the worst-case time complexity to generate and copy every subset of an `n`-element set into the result list?',
    options: ['O(2^n)', 'O(n!)', 'O(n * 2^n)', 'O(n^2)'],
    correctOptionIndex: 2,
    explanation:
      'There are 2^n subsets and copying each subset of average length n / 2 into the output takes O(n) per subset -> O(n * 2^n).',
    timeLimitSeconds: 25,
  },

  // -------------------------------------------------------------------------
  // HARD (8)
  // -------------------------------------------------------------------------
  {
    id: 'srv-comp-hard-sliding-window-k',
    category: 'COMPLEXITY',
    topic: 'Two Pointers',
    difficulty: 'hard',
    question:
      'Why does a monotonic-deque sliding-window maximum over an array of length `n` take O(n) total time?',
    options: [
      'Each index enters and leaves the deque at most once',
      'The deque re-sorts all `k` elements in O(1) time',
      'Binary search trims the deque in O(1) total steps',
      'The deque swaps elements at O(log k) boundaries once per window',
    ],
    correctOptionIndex: 0,
    explanation:
      'Each array element is pushed once and popped at most once across all n steps, giving amortized O(1) per element -> O(n) total.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-comp-hard-perms-time',
    category: 'COMPLEXITY',
    topic: 'Backtracking',
    difficulty: 'hard',
    question:
      'Generating and copying all permutations of `n` distinct elements via backtracking takes what worst-case time complexity?',
    options: ['O(n!)', 'O(n * n!)', 'O(n^2 * 2^n)', 'O(2^n * n!)'],
    correctOptionIndex: 1,
    explanation:
      'All n! leaf permutations are visited and copied in O(n) time each -> O(n * n!) total work (internal node work is bounded by O(n * n!)).',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-comp-hard-dijkstra-binary-heap',
    category: 'COMPLEXITY',
    topic: 'Graphs',
    difficulty: 'hard',
    question:
      'What is the worst-case time complexity of Dijkstra\'s algorithm with a binary min-heap on a simple connected graph (`V - 1 <= E <= V^2`) using lazy duplicate pushes?',
    options: [
      'O(V + E)',
      'O(V * E log V)',
      'O((V + E) log V)',
      'O(V^2 + E log E)',
    ],
    correctOptionIndex: 2,
    explanation:
      'At most E heap pushes occur (since each edge relaxes once) and in a simple connected graph (`V - 1 <= E <= V^2`) each heap op takes O(log E) = Theta(log V), yielding O((V + E) log V).',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-comp-hard-tsp-bitmask',
    category: 'COMPLEXITY',
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question:
      'For Traveling Salesperson DP `dp[mask][u]` over `n` cities, what are the time and space complexities?',
    options: [
      'O(n * 2^n) time, O(2^n) space',
      'O(n^2 * n!) time, O(n!) space',
      'O(3^n) time, O(n * 2^n) space',
      'O(n^2 * 2^n) time, O(n * 2^n) space',
    ],
    correctOptionIndex: 3,
    explanation:
      'There are n * 2^n DP states, and each state loops over up to n outgoing neighbor cities in O(n), giving O(n^2 * 2^n) time.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-comp-hard-submask-sum',
    category: 'COMPLEXITY',
    topic: 'Dynamic Programming',
    difficulty: 'hard',
    question:
      'Iterating ALL submasks `s` of every `n`-bit mask (`for mask = 0..(2^n - 1)` `for s = submasks(mask)`) visits how many total pairs?',
    options: ['Theta(3^n)', 'Theta(4^n)', 'Theta(n * 2^n)', 'Theta(2^n)'],
    correctOptionIndex: 0,
    explanation:
      'Each of the n bits is in 1 of 3 states across `(mask, s)`: (0,0), (1,0), or (1,1). Summing C(n, k) * 2^k by binomial theorem equals 3^n.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-comp-hard-segtree-build-query',
    category: 'COMPLEXITY',
    topic: 'Trees',
    difficulty: 'hard',
    question:
      'What are the tight worst-case time complexities to BUILD a Segment Tree over `n` elements and answer one range query?',
    options: [
      'O(n log n) build, O(log n) query',
      'O(n) build, O(log n) query',
      'O(n) build, O(1) query',
      'O(n log n) build, O(1) query',
    ],
    correctOptionIndex: 1,
    explanation:
      'Bottom-up or recursive build computes each of the <= 2n tree nodes once in O(n) total time; each range query visits <= 4 * log2(n) nodes.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-comp-hard-kmp-time-space',
    category: 'COMPLEXITY',
    topic: 'Strings',
    difficulty: 'hard',
    question:
      'Searching for a pattern of length `M` inside a text of length `N` using KMP (`lps` prefix function) requires what worst-case time and extra space?',
    options: [
      'O(N * M) time, O(1) space',
      'O((N + M) log M) time, O(M) space',
      'O(N + M) time, O(M) space',
      'O(N + M) time, O(N + M) space',
    ],
    correctOptionIndex: 2,
    explanation:
      'Building `lps` takes O(M) time and O(M) space, and the text scan never moves the text cursor backward, running in O(N) time.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-comp-hard-prim-dense',
    category: 'COMPLEXITY',
    topic: 'Greedy Algorithms',
    difficulty: 'hard',
    question:
      'On a dense graph (`E = Theta(V^2)`), why does Prim\'s MST with a Fibonacci heap beat a binary heap asymptotically?',
    options: [
      'Fibonacci heaps run Kruskal edge sorting in O(V) time',
      'Binary heaps take O(V^3) on dense graphs',
      'Fibonacci heaps avoid checking adjacency lists altogether',
      'Fibonacci heap `decreaseKey` runs in O(1) amortized, giving O(E + V log V) = O(V^2) vs binary heap O(E log V) = O(V^2 log V)',
    ],
    correctOptionIndex: 3,
    explanation:
      'Performing up to E decrease-key updates costs O(E) with a Fibonacci heap instead of O(E log V) with a binary heap, eliminating the log V factor on dense graphs.',
    timeLimitSeconds: 30,
  },
];
