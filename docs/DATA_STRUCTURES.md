# Data Structures and Algorithms in Algora

This guide follows the user-facing flow through the application and names only structures and algorithms found in the source. Complexity uses average-case costs for in-memory maps/sets and indexed SQLite lookups. Let N be the full collection size and n the relevant topic, queue, or result count.

## 1. Overall application DSA

Algora uses several reusable structures in its library tools and game. Authentication uses Werkzeug's password-hash helpers; collision detection uses axis-aligned bounding boxes (AABB).

| Area | Implementation | Why | Big-O | Code reference |
|---|---|---|---|---|
| Reusable structures | `ArrayModel` is in `frontend/src/ui/arrayVisualizer.ts`; `Stack`, `DoublyLinkedList`, `Trie`, and `RingQueue` are in `frontend/src/ds`. They support the flows below. | Keep common operations in small reusable implementations. | Array append/pop, Stack push/pop/peek, and RingQueue enqueue/dequeue: O(1); array shifts/grow and linked-list value search: O(n); Trie work depends on string length. | [frontend/src/ui/arrayVisualizer.ts](../frontend/src/ui/arrayVisualizer.ts#L4), [frontend/src/ds/RingQueue.ts](../frontend/src/ds/RingQueue.ts#L12), [frontend/src/ds/DoublyLinkedList.ts](../frontend/src/ds/DoublyLinkedList.ts#L22) |
| Password storage | Account creation hashes passwords with Werkzeug `generate_password_hash`; login verifies with `check_password_hash`. The app leaves the KDF and work factor at Werkzeug's configured default. | Store a one-way hash rather than plaintext. | O(C) per hash/check, where C is the configured KDF work; exact method/work factor is not selected in this code. | [backend/routes/auth_routes.py](../backend/routes/auth_routes.py#L79), [backend/routes/auth_routes.py](../backend/routes/auth_routes.py#L136) |
| Game collision | Movement uses bounds checks and strict AABB overlap tests against blockers, separately for the X and Y axes. | Prevent movement through canteen counters, furniture, and room edges. | O(b) per axis move for b blockers. | [frontend/src/game/home.ts](../frontend/src/game/home.ts#L364) — `moveAxis`; [frontend/src/game/home.ts](../frontend/src/game/home.ts#L372) — `intersects` |

## 2. Bookshelf: lesson flow + DSA

### Flow

1. The player opens the library and can search topic or lesson titles.
2. Selecting a topic opens its lesson list; selecting a lesson opens its content and tabs.
3. The player can move to the previous or next lesson, mark the current lesson read, or use its examples and toolbox/playground.
4. Back returns to the previous library view. Read progress and the last-opened lesson are stored locally.

### DSA used in this flow

| Step / feature | Structure or algorithm and exact implementation | Why | Big-O | Code reference |
|---|---|---|---|---|
| Search topics and lessons | A Trie indexes lowercased titles. `searchLibrary` returns prefix matches and de-duplicates up to eight results with a `Map`. | Prefix search and a small suggestion list while the player types. | Insert O(m) per title of length m; search O(p + k), where p is prefix length and k is the copied result count (at most 8). | [frontend/src/data/searchLibrary.ts](../frontend/src/data/searchLibrary.ts#L12), [frontend/src/ds/Trie.ts](../frontend/src/ds/Trie.ts#L19) |
| Open and browse lesson order | `lessonsForTopic` filters and sorts lessons by `order_no`, caches a `DoublyLinkedList` per topic in a `Map`; `prevLesson` and `nextLesson` use its links. | Maintain lesson order and support forward/backward neighboring lessons. | First list build O(N + n log n); neighbor lookup O(N + n) because `lessonById` scans all lessons and `findNode` scans the topic list. Following a link once located is O(1). | [frontend/src/data/libraryData.ts](../frontend/src/data/libraryData.ts#L36), [frontend/src/data/libraryData.ts](../frontend/src/data/libraryData.ts#L49), [frontend/src/ds/DoublyLinkedList.ts](../frontend/src/ds/DoublyLinkedList.ts#L22) |
| Back button | A `Stack<NavState>` records library views. `back()` pops the current view and peeks at the new top. | Return to the most recently visited topic, lesson, or tab. | Push/pop/peek O(1); rendering the restored view depends on its content. | [frontend/src/ui/bookshelf.ts](../frontend/src/ui/bookshelf.ts#L31), [frontend/src/ui/bookshelf.ts](../frontend/src/ui/bookshelf.ts#L121), [frontend/src/ds/Stack.ts](../frontend/src/ds/Stack.ts#L4) |
| Mark/read progress | Completion IDs are normalized through a `Set` for duplicate prevention/counting, then persisted in localStorage. The topic lesson cache uses a `Map`. | Avoid double marking and calculate per-topic completion. | Set membership/add and Map get/set average O(1); cached `topicProgress` O(n + d) for n lessons and d stored completed IDs. First list build also costs O(N + n log n). Caveat: `lessonById` uses array `.find` O(N), and `isDone` uses array `.includes` O(d). | [frontend/src/data/libraryData.ts](../frontend/src/data/libraryData.ts#L13), [frontend/src/data/libraryData.ts](../frontend/src/data/libraryData.ts#L66), [frontend/src/data/libraryData.ts](../frontend/src/data/libraryData.ts#L89) |
| Array toolbox | The lesson toolbox opens `ArrayModel`: a fixed-capacity slot array with a size counter. Insert/delete shift values; grow copies values into a larger array. | Show indexing, capacity, element movement, and array operations interactively. | Read/append/pop O(1); insert/delete/grow O(n). | [frontend/src/ui/arrayVisualizer.ts](../frontend/src/ui/arrayVisualizer.ts#L4), [frontend/src/ui/arrayVisualizer.ts](../frontend/src/ui/arrayVisualizer.ts#L33) |
| Run Python in playground | `runPython` enqueues work in a capacity-10 `RingQueue`; `runNext` dequeues one job at a time for the single worker. | Preserve request order and avoid concurrent runs in the same worker. | Enqueue/dequeue O(1); requests execute serially. | [frontend/src/runner/pyRunner.ts](../frontend/src/runner/pyRunner.ts#L17), [frontend/src/runner/pyRunner.ts](../frontend/src/runner/pyRunner.ts#L86), [frontend/src/runner/pyRunner.ts](../frontend/src/runner/pyRunner.ts#L123) |

## 3. Quiz: play, create, and share flow + DSA

### Flow

1. The player chooses an official topic, mixed review, or joins a shared quiz with a six-character code. Signed-in players can also open their own saved quizzes.
2. The player answers one question at a time; the server checks the answer and returns feedback.
3. Correct official questions can award points once per player/question. Student-created and invited quizzes are practice-only.
4. Results show a review and can lead to the leaderboard. Quiz creation uses templates to prefill drafts; sharing creates a join code.

### DSA used in this flow

| Step / feature | Structure or algorithm and exact implementation | Why | Big-O | Code reference |
|---|---|---|---|---|
| Join shared quiz | The backend trims/uppercases and validates the code, then looks up the topic in SQLite. A unique partial index on non-null `join_code` prevents duplicates and supports indexed equality lookup. | Resolve a code to its quiz without returning answer keys. | O(log t) B-tree lookup for t topics; normalization is O(1) because the code length is fixed. | [backend/routes/quiz_routes.py](../backend/routes/quiz_routes.py#L577), [backend/db.py](../backend/db.py#L48) |
| Score answers / one award per question | `submit_quiz` makes a question-ID dictionary and a per-request set to reject repeated question IDs. Correct awards use `INSERT OR IGNORE` against the `quiz_awards` composite primary key `(user_id, question_id)`. | Reject duplicate question answers in one request and prevent replay/double-submit point farming. | Build question map and validate one submission O(q + a) average, with a ≤ 20. Each persisted award insert O(log w) for w award rows. | [backend/routes/quiz_routes.py](../backend/routes/quiz_routes.py#L205), [backend/routes/quiz_routes.py](../backend/routes/quiz_routes.py#L227), [backend/schema.sql](../backend/schema.sql#L51) |
| Leaderboard | SQLite groups award rows per user and orders by answered count, score time, then user ID; Python assigns ranks over the ordered rows. | Rank students by distinct correctly answered official questions with deterministic ties. | Grouping depends on SQLite's query plan; sorting u grouped users O(u log u); rank pass O(u). | [backend/routes/quiz_routes.py](../backend/routes/quiz_routes.py#L262) |
| Templates and sample questions | Quiz maker templates and example drafts are literal frontend data. No special data structure or algorithm drives their selection; clicking a card copies the selected draft into the editor. | Make quiz creation start from editable examples. | Template selection/copy is O(c) for c fields in the chosen draft. | [frontend/src/ui/quiz.ts](../frontend/src/ui/quiz.ts#L381) |

## 4. Canteen: queue, buy, and sit flow + DSA

### Flow

1. The player walks to a stall line and joins its back; bots can also arrive behind them.
2. The counter serves the front on a timer. When the player reaches the front, the shop menu opens.
3. Buying calls the server, which returns the updated point balance; the player carries the snack.
4. The player can walk to a seat and sit to eat the snack.

### DSA used in this flow

| Step / feature | Structure or algorithm and exact implementation | Why | Big-O | Code reference |
|---|---|---|---|---|
| FIFO stall line | Each stall has a capacity-six `RingQueue<CanteenCustomer>`, mirrored by an array used to render avatars. `joinQueue` enqueues; `updateCanteenQueue` dequeues the front when its timer elapses. | Serve customers in first-in, first-out order while bounding the line. | Enqueue/dequeue O(1); updating/rendering scans the visible line O(n). | [frontend/src/game/home.ts](../frontend/src/game/home.ts#L114), [frontend/src/game/home.ts](../frontend/src/game/home.ts#L315), [frontend/src/ds/RingQueue.ts](../frontend/src/ds/RingQueue.ts#L12) |
| Movement around stalls | Candidate movement is tested against room bounds and blockers with AABB intersection; X and Y are resolved independently. | Keep walking around counter/furniture edges without passing through them. | O(b) per axis attempt for b blockers. | [frontend/src/game/home.ts](../frontend/src/game/home.ts#L364), [frontend/src/game/home.ts](../frontend/src/game/home.ts#L372) |
| Buy and carry snack | The shop UI sends the selected server item ID and uses the server-returned balance; the purchased item name selects the carried-snack artwork. No additional DSA is used in this UI step. | Keep inventory and point spending consistent with server data. | The frontend selection/dispatch is O(1); server/database work is outside this client-side algorithm summary. | [frontend/src/main.ts](../frontend/src/main.ts#L597), [frontend/src/main.ts](../frontend/src/main.ts#L602) |

## Implementation status

Every requested feature in the original inventory is implemented in the inspected source. The flow descriptions and complexity notes describe current code paths; they do not imply that every lookup uses a Map or every UI action uses a dedicated data structure.
