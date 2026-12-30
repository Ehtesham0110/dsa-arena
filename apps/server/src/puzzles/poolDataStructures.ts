import type { PuzzleDefinition } from '@dsa-arena/shared';

/**
 * DATA_STRUCTURES puzzles for the server-private Online 1v1 pool.
 * Distribution: 10 Easy, 12 Medium, 8 Hard (30 total).
 */
export const DATA_STRUCTURES_ONLINE_PUZZLES: readonly PuzzleDefinition[] = [
  // -------------------------------------------------------------------------
  // EASY (10)
  // -------------------------------------------------------------------------
  {
    id: 'srv-ds-easy-deque-ops',
    category: 'DATA_STRUCTURES',
    topic: 'Stacks and Queues',
    difficulty: 'easy',
    question:
      'Which linear container supports O(1) insertion and deletion at BOTH its front and back ends?',
    options: [
      'Singly Linked Stack',
      'Double-Ended Queue (Deque)',
      'Binary Max-Heap',
      'Sorted Array',
    ],
    correctOptionIndex: 1,
    explanation:
      'A deque (double-ended queue) exposes O(1) pushFront, popFront, pushBack, and popBack operations.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-easy-bst-max',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'easy',
    question:
      'In a valid Binary Search Tree with distinct keys, where is the node with the maximum key guaranteed to reside?',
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
    id: 'srv-ds-easy-max-heap-pop',
    category: 'DATA_STRUCTURES',
    topic: 'Heaps',
    difficulty: 'easy',
    question:
      'When extracting the maximum element from an n-element binary max-heap, what is the worst-case time complexity?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctOptionIndex: 1,
    explanation:
      'Popping swaps the last element into the root and sifts down along at most floor(log2 n) tree levels -> O(log n).',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-easy-array-dynamic',
    category: 'DATA_STRUCTURES',
    topic: 'Arrays',
    difficulty: 'easy',
    question:
      'Why does doubling capacity when a dynamic array fills up yield O(1) amortized append time?',
    options: [
      'Resizes happen only after enough O(1) appends have paid for the copy',
      'Reallocating memory always runs in constant hardware time',
      'Old elements stay in their original non-contiguous memory blocks',
      'Appending inserts at index 0 without shifting',
    ],
    correctOptionIndex: 0,
    explanation:
      'Between capacity doublings from k to 2k, k cheap O(1) appends occur before copying 2k elements, averaging O(1) per append.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-easy-string-builder',
    category: 'DATA_STRUCTURES',
    topic: 'Strings',
    difficulty: 'easy',
    question:
      'In languages with immutable strings, why can concatenating n single characters one by one in a loop degrade to O(n^2) time?',
    options: [
      'Characters cannot be hashed when stored sequentially',
      'Each concatenation allocates a new string and copies all prior characters',
      'Immutable strings require binary search before appending',
      'String length must be a power of two before resizing',
    ],
    correctOptionIndex: 1,
    explanation:
      'Copying prefixes of length 1 + 2 + ... + (n - 1) on every `+=` accumulates Theta(n^2) work unless buffered.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-easy-hash-collisions',
    category: 'DATA_STRUCTURES',
    topic: 'Hashing',
    difficulty: 'easy',
    question:
      'In a separate-chaining hash table of n entries, what causes lookup time to degrade toward O(n)?',
    options: [
      'The hash function maps keys uniformly across all buckets',
      'Load factor stays strictly below 0.5',
      'Poor hash distribution forces nearly all keys into a single bucket',
      'Keys are stored as integers instead of strings',
    ],
    correctOptionIndex: 2,
    explanation:
      'When collisions pile all n keys into one chain, searching that bucket scans O(n) entries linearly.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-easy-dll-delete-tail',
    category: 'DATA_STRUCTURES',
    topic: 'Linked Lists',
    difficulty: 'easy',
    question:
      'Which pointer makes deleting the tail node of an n-node linked list O(1) when you already hold a `tail` reference?',
    options: [
      'A `next` pointer on the head node only',
      'A sorted index array alongside the list',
      'A `random` skip pointer on every odd node',
      'A `prev` pointer from each node to its predecessor',
    ],
    correctOptionIndex: 3,
    explanation:
      'With a `prev` link (doubly linked list), `tail.prev` is found in O(1) without walking n - 1 steps from `head`.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-easy-circular-queue',
    category: 'DATA_STRUCTURES',
    topic: 'Stacks and Queues',
    difficulty: 'easy',
    question:
      'How does a fixed-capacity array-backed circular queue avoid shifting elements on `dequeue()`?',
    options: [
      'It advances a `head` index modulo capacity in O(1)',
      'It reverses the array after every insertion',
      'It replaces dequeued slots with `null` and compacts on every read',
      'It grows capacity by 1 whenever an item is removed',
    ],
    correctOptionIndex: 0,
    explanation:
      'Wrapping `head = (head + 1) % cap` reuses freed front slots in O(1) without copying remaining elements.',
    timeLimitSeconds: 20,
  },
  {
    id: 'srv-ds-easy-tree-edges',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'easy',
    question:
      'How many edges does any connected, acyclic tree with `n >= 1` vertices have?',
    options: ['n', 'n - 1', '2n - 1', 'floor(log2 n)'],
    correctOptionIndex: 1,
    explanation:
      'Every vertex except the root has exactly one parent edge, so an n-vertex tree always contains n - 1 edges.',
    timeLimitSeconds: 20,
  },

  // -------------------------------------------------------------------------
  // MEDIUM (12)
  // -------------------------------------------------------------------------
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
    id: 'srv-ds-med-trie-lookup',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'medium',
    question:
      'What is the worst-case lookup time for a key of length L in a standard Trie storing W strings?',
    options: ['O(W)', 'O(L)', 'O(log W)', 'O(W * L)'],
    correctOptionIndex: 1,
    explanation:
      'A Trie transitions one character per edge along the key, inspecting at most L nodes regardless of total dictionary size W.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-heap-index',
    category: 'DATA_STRUCTURES',
    topic: 'Heaps',
    difficulty: 'medium',
    question:
      'In a 0-indexed array representation of a binary heap, what indices hold the left and right children of node `i`?',
    options: [
      '2*i + 1 and 2*i + 2',
      '2*i and 2*i + 1',
      'i + 1 and i + 2',
      'floor(i / 2) and floor(i / 2) + 1',
    ],
    correctOptionIndex: 0,
    explanation:
      'With root at index 0, node i has children at 2*i + 1 (left) and 2*i + 2 (right), and parent at floor((i - 1) / 2).',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-hash-tombstone',
    category: 'DATA_STRUCTURES',
    topic: 'Hashing',
    difficulty: 'medium',
    question:
      'Why does deletion in a linear-probing open-addressing hash table mark a slot as a tombstone instead of empty?',
    options: [
      'To permanently block future insertions at that slot',
      'So search probes do not stop prematurely before finding keys placed later in the cluster',
      'To automatically double the table capacity on the next lookup',
      'Because hash functions cannot recompute keys for empty slots',
    ],
    correctOptionIndex: 1,
    explanation:
      'Clearing a slot to empty breaks probe chains for keys inserted past that collision; a tombstone lets lookups continue probing while allowing reuse on insert.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-lru-pair',
    category: 'DATA_STRUCTURES',
    topic: 'Linked Lists',
    difficulty: 'medium',
    question:
      'Which combination of data structures supports both `get(key)` and `put(key, val)` in O(1) time for an LRU Cache?',
    options: [
      'Min-heap + singly linked list',
      'Sorted array + stack',
      'Hash map (key -> node) + doubly linked list',
      'Binary search tree + ring buffer',
    ],
    correctOptionIndex: 2,
    explanation:
      'The hash map locates any cached node in O(1), while the doubly linked list unlinks and moves that node to MRU position in O(1).',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-queue-two-stacks',
    category: 'DATA_STRUCTURES',
    topic: 'Stacks and Queues',
    difficulty: 'medium',
    question:
      'When implementing a FIFO queue with `inStack` and `outStack`, why is each `enqueue` and `dequeue` O(1) amortized?',
    options: [
      '`outStack` is sorted after every push into `inStack`',
      'Both stacks are cleared whenever `inStack` reaches half capacity',
      '`inStack` flips elements on every `enqueue` call',
      'Each element is moved from `inStack` to `outStack` at most once',
    ],
    correctOptionIndex: 3,
    explanation:
      'Elements are transferred only when `outStack` is empty, so each item is pushed and popped at most twice across all operations.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-mono-deque-invariant',
    category: 'DATA_STRUCTURES',
    topic: 'Stacks and Queues',
    difficulty: 'medium',
    question:
      'In a monotonic deque solving Sliding Window Maximum, when should indices be evicted from the BACK vs FRONT?',
    options: [
      'Pop from BACK while `nums[back] <= nums[i]`; pop from FRONT when out of window',
      'Pop from FRONT while `nums[front] <= nums[i]`; pop from BACK when out of window',
      'Pop only from FRONT for both value pruning and window expiration',
      'Pop from BACK only when the window shrinks below size k',
    ],
    correctOptionIndex: 0,
    explanation:
      'Smaller/equal elements at the back can never become future maximums (pop back), while expired indices leave from the front.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-bst-lca',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'medium',
    question:
      'In a valid BST with distinct keys, how is the Lowest Common Ancestor of `p` and `q` identified while walking down from the root?',
    options: [
      'The deepest node whose key exceeds both `p` and `q`',
      'The first node whose key lies in `[min(p, q), max(p, q)]` inclusive',
      'Always the parent of the smaller key among `p` and `q`',
      'The first node with two non-null children',
    ],
    correctOptionIndex: 1,
    explanation:
      'If both keys are smaller, LCA is left; if both are larger, LCA is right; the first split point (or match with p/q) is their LCA.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-graph-adj-choice',
    category: 'DATA_STRUCTURES',
    topic: 'Graphs',
    difficulty: 'medium',
    question:
      'For a sparse graph with `V = 100,000` vertices and `E = 250,000` edges, why is an adjacency list strongly preferred over an adjacency matrix?',
    options: [
      'Adjacency matrices cannot represent directed graphs',
      'Adjacency lists answer arbitrary `(u, v)` edge queries in strictly O(1)',
      'An adjacency matrix uses O(V^2) (~10^10 entries) vs O(V + E) for an adjacency list',
      'Adjacency lists automatically keep vertices in topological order',
    ],
    correctOptionIndex: 2,
    explanation:
      'A V x V matrix for V = 10^5 needs 10^10 entries, whereas an adjacency list stores only O(V + E) ~ 3.5 * 10^5 entries.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-diff-array',
    category: 'DATA_STRUCTURES',
    topic: 'Arrays',
    difficulty: 'medium',
    question:
      'Which two updates record adding `+v` to every element in subarray `[L, R]` using a difference array `diff` (0-indexed, length n)?',
    options: [
      '`diff[L] -= v` and `diff[R] += v`',
      '`diff[0] += v` and `diff[R - L] -= v`',
      '`diff[L] += v` and (if `R + 1 < n`) `diff[R + 1] += v`',
      '`diff[L] += v` and (if `R + 1 < n`) `diff[R + 1] -= v`',
    ],
    correctOptionIndex: 3,
    explanation:
      'Adding +v at L propagates through prefix sums from L onward, and subtracting v at R + 1 cancels the addition after R.',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-rolling-hash',
    category: 'DATA_STRUCTURES',
    topic: 'Strings',
    difficulty: 'medium',
    question:
      'How does Rabin-Karp compute the polynomial hash of the next length-m window `s[i+1 .. i+m]` in O(1) time?',
    options: [
      'Subtract the outgoing `s[i] * B^(m-1)` contribution, multiply by `B`, and add `s[i+m]` mod `M`',
      'XOR all `m` characters together modulo `M`',
      'Re-hash only the middle `m / 2` characters each step',
      'Reverse the window and multiply character codes by `m`',
    ],
    correctOptionIndex: 0,
    explanation:
      'Removing the highest-order term `s[i] * B^(m-1)`, shifting remaining terms left by `* B`, and adding `s[i+m]` updates the rolling hash in O(1).',
    timeLimitSeconds: 25,
  },
  {
    id: 'srv-ds-med-huffman-heap',
    category: 'DATA_STRUCTURES',
    topic: 'Greedy Algorithms',
    difficulty: 'medium',
    question:
      'Which data structure lets Huffman coding repeatedly merge the two lowest-frequency trees in O(n log n) total time?',
    options: [
      'Singly linked list ordered by character ASCII value',
      'Binary min-heap keyed by node frequency',
      'FIFO queue initialized in alphabetical order',
      'Hash table mapping frequencies to bitmasks',
    ],
    correctOptionIndex: 1,
    explanation:
      'Each of the n - 1 merges performs two extract-min operations and one insert on a min-heap in O(log n) each.',
    timeLimitSeconds: 25,
  },

  // -------------------------------------------------------------------------
  // HARD (8)
  // -------------------------------------------------------------------------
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
  {
    id: 'srv-ds-hard-segtree-lazy',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'hard',
    question:
      'How does lazy propagation keep both range-update and range-query operations O(log n) in a Segment Tree?',
    options: [
      'It rebuilds only the leaf array after every query',
      'It stores pending updates at covered internal nodes and pushes them to children only when descended into',
      'It converts the binary tree into a balanced linked list during updates',
      'It precomputes all O(n^2) interval answers in a hash map',
    ],
    correctOptionIndex: 1,
    explanation:
      'Marking a fully covered O(log n) segment node without recursing into its subtree keeps updates O(log n) and defers child propagation until needed.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-ds-hard-bit-fenwick',
    category: 'DATA_STRUCTURES',
    topic: 'Trees',
    difficulty: 'hard',
    question:
      'In a 1-indexed Binary Indexed (Fenwick) Tree, what range of indices does `tree[i]` summarize?',
    options: [
      'All elements from `1` to `i` inclusive',
      'Only the two direct children `tree[2*i]` and `tree[2*i + 1]`',
      'A block of size `i & -i` ending at `i`: `[i - (i & -i) + 1 .. i]`',
      'A fixed block of size `floor(sqrt(n))` starting at `i`',
    ],
    correctOptionIndex: 2,
    explanation:
      'Isolating the lowest set bit `lsb = i & -i` defines the responsibility length stored at `tree[i]`, allowing prefix sums in <= log2(n) jumps.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-ds-hard-two-heap-median',
    category: 'DATA_STRUCTURES',
    topic: 'Heaps',
    difficulty: 'hard',
    question:
      'To maintain the streaming median in O(log n) per insert using `low` (max-heap) and `high` (min-heap), with `low` holding the extra element whenever total elements are odd, what two invariants must hold after rebalancing?',
    options: [
      '`low.peek() >= high.peek()` and `abs(low.size - high.size) <= 1`',
      '`low` stores positive numbers only and `high` stores negative numbers only',
      'Both heaps must have equal maximum elements at all times',
      'Every value in `low` <= every value in `high` and `0 <= low.size - high.size <= 1`',
    ],
    correctOptionIndex: 3,
    explanation:
      'Keeping the smaller half in max-heap `low` (holding the extra element on odd counts) and larger half in min-heap `high` maintains `0 <= low.size - high.size <= 1` and exposes the median directly from heap tops.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-ds-hard-bipartite-prop',
    category: 'DATA_STRUCTURES',
    topic: 'Graphs',
    difficulty: 'hard',
    question:
      'Which graph condition makes 2-coloring all vertices with two colors (bipartite partition) IMPOSSIBLE?',
    options: [
      'Presence of at least one odd-length cycle',
      'Presence of any cycle of even length',
      'Maximum vertex degree exceeding 2',
      'Having multiple disconnected components',
    ],
    correctOptionIndex: 0,
    explanation:
      'Alternating colors around an odd-length cycle forces two adjacent endpoints to share the same color; even cycles and trees are always 2-colorable.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-ds-hard-dsu-rollback',
    category: 'DATA_STRUCTURES',
    topic: 'Disjoint Set Union',
    difficulty: 'hard',
    question:
      'When implementing a Rollback DSU (supporting `undo` of recent unions), why must path compression be DISABLED?',
    options: [
      'Path compression prevents union by rank from working',
      'Path compression mutates O(log n) ancestor pointers per `find`, making per-merge O(1) rollback impossible',
      'Path compression requires floating-point ranks',
      'Path compression converts the DSU into a directed cyclic graph',
    ],
    correctOptionIndex: 1,
    explanation:
      'Union-by-rank/size alone changes only 1 parent pointer per merge (reversible in O(1) via a history stack) while keeping queries O(log n).',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-ds-hard-consistent-hash',
    category: 'DATA_STRUCTURES',
    topic: 'Hashing',
    difficulty: 'hard',
    question:
      'In Consistent Hashing across `S` servers, why does adding or removing 1 server move only ~`1 / S` of keys instead of almost all keys?',
    options: [
      'Keys are stored redundantly on all `S` servers simultaneously',
      'Each key hashes via `hash(key) % S` directly',
      'Keys map clockwise onto a shared hash ring, so only the single segment owned by the changed node shifts',
      'Servers dynamically swap hash functions every O(log S) requests',
    ],
    correctOptionIndex: 2,
    explanation:
      'Only keys in the ring arc immediately preceding the added or removed server rebind to a new successor, leaving all other key ranges intact.',
    timeLimitSeconds: 30,
  },
  {
    id: 'srv-ds-hard-aho-corasick',
    category: 'DATA_STRUCTURES',
    topic: 'Strings',
    difficulty: 'hard',
    question:
      'What role do failure links play on top of a Trie in the Aho-Corasick multi-pattern string matcher?',
    options: [
      'They balance Trie node heights to O(log L)',
      'They compress duplicate suffixes into a suffix array',
      'They sort dictionary patterns lexicographically during traversal',
      'They jump to the longest proper suffix present in the Trie on mismatch so text scans in linear time',
    ],
    correctOptionIndex: 3,
    explanation:
      'Like KMP fallback links extended to a Trie, failure links redirect mismatches to the longest valid prefix-suffix without backtracking in the input text.',
    timeLimitSeconds: 30,
  },
];
