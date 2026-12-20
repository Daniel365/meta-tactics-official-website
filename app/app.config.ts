// 全局统一配置：品牌、联系方式、书库信息都在这里维护
// 文章里反复出现的「知光 / 知光共创 / 联系方式」全部引用这里，避免散落各处。
export default defineAppConfig({
  brand: {
    name: '知光AI',
    community: '知光共创',
    fullName: '知光互动AI',
    tagline: '知识付费 + 陪跑服务 + AI工具',
    description: '知光AI 共创系列文档书库：从引流认知、私域打粉到销转 SOP，再到 AI 工具与 FDE 落地案例的内部手册。',
  },
  contact: {
    owner: '刘枪枪',
    wechat: 'zq872464',
    slogans: ['知光共创-相伴十年', '做AI赛道的领军者'],
    note: '文档中提供的联系方式，由全局配置统一维护',
  },
  library: {
    title: '知光共创书库',
    kicker: '内部资料 · 持续更新',
  },
})
