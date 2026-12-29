/**
 * What small models get wrong when they explain. A 9B model teaches TIME_WAIT
 * well and then calls it 2 RTT on one line and 4 on the next. When a question
 * touches one of these topics, the facts go into the prompt.
 */
const FACTS: [RegExp, string][] = [
  // Networks
  [/time[-_ ]?wait/i, "TIME_WAIT lasts 2 MSL (maximum segment lifetime), not a number of round trips: 60 s on Linux. The side that closes first enters it, after it sends the last ACK. Two reasons: the last ACK may be lost and must be sent again, and old segments must die out before the same four-tuple is used again. On a server that ACCEPTS connections they are mostly harmless: all clients share its one listening port, so it does not run out of ports, does not refuse new clients and its backlog does not fill; each socket costs a little memory. They hurt a machine that OPENS many connections to one address, such as a proxy to its backend: it runs out of about 28,000 local ports. Cures: keep connections alive and pool them, so that fewer are closed; let the CLIENT close first, so that the waiting is done there and not on the server; tcp_tw_reuse for outgoing connections."],
  [/three[- ]way|3[- ]way handshake|\bSYN\b/i, "The TCP handshake is SYN, SYN-ACK, ACK, and takes one round trip before the client can send data. Each side tells the other its first sequence number. A SYN and a FIN each use up one sequence number."],
  [/congestion (?:control|window|avoidance)|slow start|\bcwnd\b/i, "Congestion control protects the network (cwnd, set by the sender); flow control protects the receiver (rwnd, told by the receiver). The sender may have min(cwnd, rwnd) in flight. Slow start doubles cwnd each round trip; congestion avoidance adds about 1 MSS each round trip. Three duplicate ACKs: Reno halves cwnd. Timeout: cwnd goes back to 1 MSS."],
  [/\bTCP\b.*\bUDP\b|\bUDP\b.*\bTCP\b/i, "TCP: a connection, ordered bytes, sent again when lost, flow and congestion control, header of at least 20 bytes. UDP: no connection, separate datagrams, no order, no resending, header of 8 bytes. UDP does have a checksum."],
  [/\bTLS\b|\bHTTPS\b|\bSSL\b/i, "TLS 1.3 needs one round trip for the handshake, TLS 1.2 two, both after the TCP handshake. The certificate proves who the server is. Public-key methods only agree on a key; the data itself is encrypted with a symmetric cipher such as AES."],
  [/\bDNS\b/i, "DNS lookup: the resolver asks a root server, then the TLD server, then the authoritative server, and keeps the answer for its TTL. It mostly uses UDP port 53, and TCP for large answers and zone transfers."],
  [/\bsubnet|\bCIDR\b/i, "A /n network has 2^(32-n) addresses, and 2^(32-n) - 2 for hosts, because the network and broadcast addresses are taken (a /31 between two routers is the exception)."],
  [/\bARP\b|\bNAT\b|default gateway/i, "ARP finds the MAC address of an IP address on the same link; for another network the MAC is that of the gateway. IP addresses stay the same from end to end unless there is NAT; MAC addresses change at every router."],
  // Operating systems
  [/dead-?lock/i, "Deadlock needs four conditions at once: mutual exclusion, hold and wait, no preemption, circular wait. A fixed order of locks breaks circular wait. Each thread HOLDS one lock and WAITS for the one the other holds. An unsafe state is not yet a deadlock."],
  [/\bmutex|\bsemaphore|critical section|race condition/i, "A mutex has an owner: only the thread that locked it unlocks it. A semaphore is a counter that any thread may signal. A condition variable is waited on inside a while loop, holding the mutex, because of spurious wakeups. x++ is read, add, write: three steps, not atomic."],
  [/virtual memory|page table|\bTLB\b|page fault|\bpaging\b/i, "The TLB is a cache of page table entries, looked up first. A TLB miss means walking the page table; it is not a page fault. A page fault means that the page is not in memory, and the OS loads it. Paging has internal fragmentation, segmentation has external fragmentation. Thrashing: more time spent on page faults than on work."],
  [/process(?:es)? (?:and|vs\.?|versus|or|from) (?:a )?thread|thread(?:s)? (?:and|vs\.?|versus) process|context switch/i, "Threads of one process share code, heap, globals and open files; each has its own stack, registers and program counter. A switch between processes also changes the address space, which costs TLB entries, so it is dearer than a switch between threads."],
  // Databases
  [/\bB\s?\+?[- ]?trees?\b|\bindex(?:es|ing)?\b.*\b(?:database|sql|table)|\b(?:database|sql)\w*\b.*\bindex/i, "In a B+ tree only the leaves point to rows, and the leaves are linked, so a range scan walks along them. One node is one disk page with hundreds of keys, so 3 or 4 levels reach many millions of rows: few page reads. A balanced binary tree over a million keys is about 20 levels, each perhaps a disk read. A hash index is O(1) for one key but cannot do ranges, sorting or prefixes."],
  [/\bisolation level|dirty read|phantom|\bACID\b|serializab|\bMVCC\b/i, "ACID: atomicity, consistency, isolation, durability. Read uncommitted allows dirty reads; read committed stops those; repeatable read also stops non-repeatable reads; serializable also stops phantoms. The write-ahead log gives atomicity and durability. With MVCC readers do not block writers."],
  [/normali[sz]ation|\b[1-3]NF\b|\bBCNF\b/i, "2NF: no non-key attribute depends on a part of a candidate key. 3NF: for every X -> A, X is a superkey or A is part of a candidate key. BCNF: X is always a superkey. A 3NF decomposition can always be lossless and keep all dependencies; BCNF is lossless but may lose dependencies."],
  [/\bCAP theorem|\bconsistency\b.*\bavailability\b/i, "CAP: when the network is partitioned, a system must give up either consistency (every read sees the latest write) or availability (every request gets an answer). Without a partition it can have both. The C of CAP is not the C of ACID."],
  // Data structures and algorithms
  [/quick-?sort/i, "Quicksort: average O(n log n), worst O(n^2) when the pivot is always the smallest or largest, such as the first element of a sorted array. In place apart from the stack, and not stable."],
  [/merge-?sort/i, "Merge sort: O(n log n) in every case, stable, needs O(n) extra space for arrays."],
  [/\bheap(?:s|ify|sort)?\b|priority queue/i, "A binary heap keeps only parent and child in order; it is not sorted. Insert and extract O(log n), look at the top O(1), search O(n). Building it bottom-up from n items takes O(n), not O(n log n)."],
  [/hash (?:table|map|function)|hashing|\bhashmap/i, "A hash table takes O(1) on average and O(n) in the worst case. The load factor is items / buckets; growing the table costs O(n) once and O(1) per insert on average. Keys are not kept in order."],
  [/dijkstra|bellman/i, "Dijkstra settles the nearest unsettled node and needs weights that are not negative; with a binary heap it takes O((V + E) log V). Bellman-Ford allows negative weights, takes O(VE) and finds negative cycles."],
  [/dynamic programming|memoi[sz]/i, "Dynamic programming needs overlapping subproblems and optimal substructure. Memoization goes top-down with a cache, tabulation bottom-up with a table. 0/1 knapsack in O(nW) is pseudo-polynomial."],
  [/\bAVL\b|red-?black|balanced (?:binary )?(?:search )?tree/i, "AVL trees: the heights of the two subtrees differ by at most 1, so lookups are a little faster. Red-black trees: height at most 2 log2(n + 1), with fewer rotations on updates. Both O(log n)."],
  // Machine learning
  [/scaled dot|attention|transformer/i, "Attention: softmax(Q K^T / sqrt(d_k)) V. If the parts of q and k are independent with mean 0 and variance 1, q . k has variance d_k, so typical scores grow like sqrt(d_k). Dividing by sqrt(d_k) brings the variance back to 1. Without it large scores make the softmax put nearly all weight on one token (close to 1, the rest close to 0); that is where its gradient is close to 0, so learning stalls."],
  [/vanishing|exploding grad/i, "Backprop multiplies one factor per layer. The slope of a sigmoid is at most 0.25, so many layers make the gradient vanish; weights with large norms make it explode. Cures: ReLU, residual connections, normalization, good initialization; clipping only helps against exploding ones."],
  [/batch ?norm|layer ?norm/i, "Batch norm normalizes each feature over the batch, and uses running averages at test time. Layer norm normalizes over the features of one example, does not depend on the batch, and is what transformers use. Both then learn a scale and a shift."],
  [/overfit|regulari[sz]|bias[- ]variance|\blasso\b|\bridge\b/i, "High bias: bad on training and on test data. High variance: good on training, bad on test data. L1 (lasso) makes some weights exactly 0; L2 (ridge) makes them small but rarely 0. More data cures variance, not bias."],
  [/cross[- ]entropy|softmax/i, "For softmax with cross-entropy the gradient with respect to the logits is p - y. Cross-entropy uses the natural logarithm unless bits are asked for. Softmax does not change when the same number is added to every logit."],
  [/gradient descent|learning rate|\badam\b|\bSGD\b/i, "Gradient descent: w <- w - lr * gradient, against the gradient. Too large a rate diverges, too small a rate is slow. Adam keeps running averages of the gradient and of its square, and corrects their bias towards 0 at the start."],
  [/precision\b.*\brecall|recall\b.*\bprecision|\bF1\b|\bROC\b|\bAUC\b/i, "Precision = TP / (TP + FP). Recall = TP / (TP + FN). F1 is their harmonic mean. ROC plots the true positive rate against the false positive rate; with few positives a precision-recall curve says more."],
  [/random forest|boosting|\bbagging|decision tree/i, "Bagging and random forests train deep trees independently on bootstrap samples and average them, which lowers variance. Boosting trains small trees one after the other on what is still wrong, which mostly lowers bias."],
  [/\bPCA\b|principal component/i, "PCA: centre the data, then take the eigenvectors of the covariance matrix with the largest eigenvalues. Eigenvalue / sum of eigenvalues is the share of variance explained. It needs no labels, and features on different scales should be standardized first."],
  [/\bLSTM\b|\bRNN\b|\bGRU\b/i, "An LSTM has three gates (forget, input, output) and a cell state that is changed by adding, so gradients last longer. A GRU has two gates (reset, update) and no separate cell state."],
  // Systems
  [/rate limit|token bucket|leaky bucket|sliding window (?:log|counter)/i, "Token bucket: tokens drip in at the allowed rate up to the size of the bucket; a request takes one, and without a token it is refused. It allows bursts up to the bucket size. Sliding window log keeps a timestamp per request: exact, but much memory. Sliding window counter: this window plus a weighted share of the last one, cheap and nearly exact. Fixed windows allow twice the limit around the border. Many servers share the counts in Redis, changed atomically (INCR or a Lua script), or each takes a share of the limit and is less exact."],
  [/consistent hash/i, "Consistent hashing puts servers and keys on a ring; a key belongs to the next server clockwise. When one of n servers comes or goes, about 1/n of the keys move, against nearly all with hash mod n. Virtual nodes even out the load."],
  [/\bcach(?:e|ing)\b/i, "Cache-aside: read the cache, on a miss read the database and fill the cache; on a write, update the database and delete the cached entry. Write-through writes both at once; write-back writes the database later and can lose data. Average access time = hit time + miss rate x miss penalty."],
  [/load balanc/i, "Layer 4 load balancers look at addresses and ports only; layer 7 ones read HTTP and can route by path. Round robin ignores how busy a server is, least connections does not."],
  [/\bpipelin(?:e|ing)\b.*\b(?:cpu|hazard|instruction|processor|stall)|\bhazards?\b/i, "Pipeline hazards: structural, data and control. Forwarding cures most data hazards, but a load followed at once by its use still costs one stall in the five-stage pipeline. Pipelining raises throughput; one instruction does not get faster."],
  // Electrical, mechanical, civil
  [/\bBJT\b|\bMOSFET\b|\btransistor/i, "A BJT amplifies in the active region (base-emitter forward, base-collector reverse) with I_C = beta I_B. A MOSFET amplifies in saturation (V_DS >= V_GS - V_th); its triode region is the closed switch. A BJT in SATURATION is the closed switch: the word means the opposite for the two."],
  [/\bop[- ]?amp|operational amplifier/i, "Ideal op-amp with negative feedback: no current into the inputs, and both inputs at the same voltage. Inverting gain -Rf/Rin, non-inverting gain 1 + Rf/Rin. With positive feedback the inputs are not at the same voltage."],
  [/th[eé]venin|norton/i, "Thevenin: V_th is the open-circuit voltage; R_th is seen with voltage sources shorted and current sources opened (dependent sources stay). I_N = V_th / R_th. Maximum power goes to a load equal to R_th, at an efficiency of 50 %."],
  [/nyquist|sampling theorem|aliasing/i, "Sampling needs more than twice the highest frequency in the signal. A tone f sampled at fs below that shows up at |f - k fs|. The low-pass filter against aliasing comes BEFORE the sampler."],
  [/\bPID\b|bode|phase margin|root locus/i, "P speeds up but leaves an error for a step on a type 0 plant; I removes the steady error but takes phase and can overshoot; D adds phase and damping but amplifies noise. Phase margin = 180 degrees + phase at the frequency where the gain is 1."],
  [/carnot|second law|entropy (?:of|change)|heat engine/i, "Carnot efficiency = 1 - Tc/Th with kelvin. No engine between the same two temperatures does better, and every reversible one does as well. The entropy of a system can fall; that of the system and its surroundings together cannot."],
  [/bernoulli|reynolds|laminar|turbulent/i, "Bernoulli holds along a streamline for steady, incompressible flow without friction. Pipe flow is laminar below a Reynolds number of about 2300 (friction factor 64/Re, Darcy) and turbulent above about 4000."],
  [/bending moment|shear force|\bbeam\b/i, "dM/dx = V and dV/dx = -w. The bending moment is largest where the shear force is zero. Simply supported beam: wL^2/8 for a load spread evenly, PL/4 for a point load in the middle. Bending stress is largest at the outer fibres, shear stress at the neutral axis."],
];

/** The facts for a question: of its first words' topics, at most three. */
export function factsFor(question: string): string {
  const hits = FACTS.flatMap(([when, fact]) => {
    const at = question.search(when);
    return at < 0 ? [] : [{ at, fact }];
  });
  return hits
    .sort((a, b) => a.at - b.at)
    .slice(0, 3)
    .map((h) => `- ${h.fact}`)
    .join("\n");
}

/** The lines for the prompt, or nothing. */
export function factLines(question: string): string {
  const facts = factsFor(question);
  return facts && `Checked facts on this topic. Say and write nothing that goes against them, and take names and numbers from here. Teach them in your own words and use only what the question needs:\n${facts}`;
}
