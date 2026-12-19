// Synthetic test data only. Expected values are independently specified.
export const fixtures = [
  [[], [false,false,false,false,false]],
  [['README.md'],[true,false,false,false,false]],
  [['LICENSE'],[false,true,false,false,false]],
  [['CONTRIBUTING.md'],[false,false,true,false,false]],
  [['.github/workflows/ci.yml'],[false,false,false,true,false]],
  [['package.json'],[false,false,false,false,true]],
  [['README.md','LICENSE','package.json'],[true,true,false,false,true]],
  [['readme.rst','.github/CONTRIBUTING.md'],[true,false,true,false,false]],
  [['.github/workflows/test.yaml','pyproject.toml','COPYING'],[false,true,false,true,true]],
  [['README','LICENSE.txt','CONTRIBUTING.md','.github/workflows/build.yml','go.mod'],[true,true,true,true,true]],
];
