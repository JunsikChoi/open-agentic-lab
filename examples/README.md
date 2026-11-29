# Example data

`demo.csv` is entirely fabricated test data. It does not represent a real star, river, building, battery, climate observation, simulation of a natural process, measurement, or published research dataset.

The three columns contain invented targets, candidate predictions, and reference predictions, all dimensionless. The reviewed fixture worker computes mean absolute error across all ten rows. The candidate has total absolute error 7 and MAE 0.7. The baseline has total absolute error 17 and MAE 1.7. All ten rows belong to one software fixture without a training or independent evaluation split. The result carries the **demo** designation.

The fixed file identity is `oal.demo.v1`, SHA-256 `efc7402c4a4aa2f6eaa72220b913f37c308816dd489b04db9594895b5ba15d7b`. Preserve the original bytes including LF line endings. Reproduce the calculation with `python -m unittest tests.test_fixture -v`. See the [worker runtime requirements](../workers/README.md).

`opportunities.json` is a curated starting backlog with source links, testable questions, data references, proposed evaluation and uncertainty. Its entries are candidates, not verified open problems, findings, or executable tasks.

The file is part of the software's example fixtures and can be reused under the repository license. Keep your own unpublished and restricted research data outside this examples directory and the public source repository.
