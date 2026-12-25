# @sora-soft/etcd-component

## 2.2.6

### Patch Changes

- Updated dependencies [86a30bf]
  - @sora-soft/framework@2.4.0

## 2.2.5

### Patch Changes

- Updated dependencies [0c933e0]
  - @sora-soft/framework@2.3.0

## 2.2.4

### Patch Changes

- 92bd677: 修复 ETCDDiscovery 关闭时误释放 EtcdComponent 共享 lease 的问题，EtcdComponent 新增 createLease 接口，ETCDDiscovery 改为持有独享的私有 lease

## 2.2.3

### Patch Changes

- Updated dependencies
  - @sora-soft/framework@2.2.2

## 2.2.2

### Patch Changes

- Updated dependencies
  - @sora-soft/framework@2.2.1

## 2.2.1

### Patch Changes

- 656d8b1: feat: 修改项目模板中的问题

## 2.2.0

### Minor Changes

- 3eb0584: 放弃 vite 编译链，使用 ts-patch + jest 测试平台
- 7bed083: 重新使用 ts-patch 作为编译器

### Patch Changes

- Updated dependencies [ae9abda]
- Updated dependencies [3eb0584]
- Updated dependencies [7bed083]
  - @sora-soft/framework@2.2.0
  - @sora-soft/typia-decorator@2.2.0

## 2.1.0

### Minor Changes

- a442c83: 修复 vite 编译报错的问题

### Patch Changes

- Updated dependencies [a442c83]
  - @sora-soft/typia-decorator@2.1.0
  - @sora-soft/framework@2.1.0

## 2.0.4

### Patch Changes

- Updated dependencies
  - @sora-soft/framework@2.0.4

## 2.0.3

### Patch Changes

- Updated dependencies [e658274]
- Updated dependencies [5adba31]
  - @sora-soft/framework@2.0.3

## 2.0.2

### Patch Changes

- 926d960: 为 component 依赖库添加文档
- Updated dependencies [827dcd3]
- Updated dependencies [24c4d48]
  - @sora-soft/framework@2.0.2
  - @sora-soft/typia-decorator@2.0.2
