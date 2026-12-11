# US-COLUMN-04 — Validate unknown input with reusable JSON predicates

As an application developer, I want to check input before assigning it to a model and reuse that check on hydration so both entry points enforce the same rule.

**Status:** Current.
**Access:** Application developer. Direct calls require no Lucid model.
**Entry:** Import `isBoolean`, `isOneOf` and `isArrayOf` from the package root. Call `isBoolean(value)` directly, or call the type predicate that `isOneOf(values)` or `isArrayOf(acceptsValue)` returns.
**Documentation:** [API](../README.md#api), [Errors](../README.md#errors).
**Source:** [Type predicates](../src/json_column.ts), [JsonTypePredicate](../src/types.ts).
**Coverage:** [Runtime and type-level cases](../tests/json_column.spec.ts).

## Acceptance criteria

- `isBoolean(value)` takes an unknown value. `isOneOf(values)` requires a readonly or mutable array of strings and numbers; `isArrayOf(acceptsValue)` requires an element type predicate. Neither factory supplies a default. Returned predicates take one unknown value and return a boolean.
- `isBoolean` accepts only the primitive values `true` and `false`.
- `isOneOf(values)` snapshots the supplied string and number members. Changing the original list afterwards has no effect. Holes add no member, an empty list accepts nothing and a numeric member never matches its string spelling. Membership uses `Set.has`, which treats `NaN` as matching itself and `-0` and `0` as equal. A standalone match does not establish that the value survives JSON serialization.
- A readonly tuple of literal members with unchanged contents narrows to its union. A mutable tuple, a dynamic list, a union of alternative tuples, a partially known tuple or a patterned string member only establishes validated membership. Rejection of such a value leaves other values of its underlying type possible.
- `isArrayOf(acceptsValue)` accepts an empty array or an array with an own element at every index that passes the element predicate. A hole, inherited-only index, failing element or non-array returns false. The array predicate stops at the first failure. Nested predicates apply these rules at each depth.
- A successful array check narrows to the validated dense array type. A failed check leaves ordinary arrays possible. The corresponding JSON column accepts ordinary typed arrays as write inputs and checks them at runtime.
- An application may supply its own `JsonTypePredicate<T>`. Its type predicate supplies the TypeScript narrowing and its implementation decides runtime membership. Exceptions it throws propagate to the caller.

## User flow

```mermaid
flowchart TD
    A["Choose a boolean, list, array or application rule"] --> B{"Does the input pass the rule?"}
    B -->|True| C["Use the narrowed value"]
    B -->|False| D["Handle invalid input"]
    B -->|Predicate throws| E["Handle an exception from a supplied predicate"]
```

## Code flow

```mermaid
flowchart TD
    B["isBoolean(value)"] --> B1["Return typeof value === boolean"]
    O["isOneOf(values)"] --> O1["Snapshot own indexed members into Set"]
    O1 --> O2["Return predicate"]
    O2 --> O3["On invocation, return allowed.has(value)"]
    A["isArrayOf(acceptsValue)"] --> A1["Return predicate"]
    A1 --> A2{"On invocation, does Array.isArray(value) pass?"}
    A2 -->|No| F["Return false"]
    A2 -->|Yes| I["index = 0"]
    I --> L{"index < value.length?"}
    L -->|No| T["Return true"]
    L -->|Yes| H{"Object.hasOwn(value, index)?"}
    H -->|No| F
    H -->|Yes| V{"acceptsValue(value[index])?"}
    V -->|False| F
    V -->|Throws| E["Propagate error"]
    V -->|True| N["Increment index"]
    N --> L
    P["Call the host JsonTypePredicate directly"] --> R["Use its boolean result or propagate its exception"]
```

The loop checks presence and membership together at each index.

**Code references:** [isBoolean](../src/json_column.ts#L54), [isOneOf](../src/json_column.ts#L72), [isArrayOf](../src/json_column.ts#L95), [JsonTypePredicate](../src/types.ts#L10).
