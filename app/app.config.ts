// 全局统一配置：品牌、联系方式、书库信息都在这里维护
// 文章里反复出现的「知光 / 知光共创 / 联系方式」全部引用这里，避免散落各处。
export default defineAppConfig({
  brand: {
    name: 'Daniel',
    community: '知光共创',
    fullName: 'Daniel',
    tagline: '技术 × 流量 × 变现',
    description: 'Daniel 的个人主页：技术分享、产品孵化与知识库。',
  },
  contact: {
    owner: 'Daniel',
    wechat: 'zq872464',
    slogans: ['技术 × 流量 × 变现'],
    note: '联系方式由后台维护，改一处全站生效',
  },
  library: {
    title: '知识库',
    kicker: '持续更新',
  },
})
