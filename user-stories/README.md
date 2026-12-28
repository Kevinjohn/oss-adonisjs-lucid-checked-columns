# User story catalogue

Reviewed source: [`27230747f4206ab4a234821599c34cca6884eb39`](https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/commit/27230747f4206ab4a234821599c34cca6884eb39) (`main`, package v0.7.4). All six stories carry forward from [`6a24544e`](https://github.com/Kevinjohn/oss-adonisjs-lucid-checked-columns/commit/6a24544eef14e20735a8fdb1c2f57729358a2f34) (v0.7.3), including [querying checked JSON](US-COLUMN-06-query-checked-json.md). [Storing a checked boolean](US-COLUMN-07-store-checked-boolean.md) was added after that review. The review covers Lucid’s column hooks, SQLite and PostgreSQL storage, and the public imports available to an installed consumer.

## Index

| Story                                                       | Action                                                   | Status  |
| ----------------------------------------------------------- | -------------------------------------------------------- | ------- |
| [US-COLUMN-01](US-COLUMN-01-store-checked-json.md)          | Store a checked JSON property                            | Current |
| [US-COLUMN-02](US-COLUMN-02-store-iso-date-or-timestamp.md) | Store a checked ISO date or timestamp                    | Current |
| [US-COLUMN-03](US-COLUMN-03-find-json-columns.md)           | Find a model's JSON columns for writes outside the model | Current |
| [US-COLUMN-04](US-COLUMN-04-compose-json-predicates.md)     | Validate unknown input with reusable JSON predicates     | Current |
| [US-COLUMN-05](US-COLUMN-05-consume-installed-package.md)   | Use the installed package from a typed Lucid model       | Current |
| [US-COLUMN-06](US-COLUMN-06-query-checked-json.md)          | Find records by a checked JSON value                     | Current |
| [US-COLUMN-07](US-COLUMN-07-store-checked-boolean.md)       | Store a checked boolean                                  | Current |

## Files

- [Template and maintenance rules](TEMPLATE.md)
- [Roles, interfaces and source map](REFERENCE.md)
- [Capability coverage](COVERAGE.md)
- [Decision gaps](GAPS.md)
