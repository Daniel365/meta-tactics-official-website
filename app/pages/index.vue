<script setup lang="ts">
import booksData from '~/data/books.json'

const appConfig = useAppConfig()
const brand = appConfig.brand
const library = appConfig.library
const contact = appConfig.contact
const books = booksData.books
const bookCount = books.length
const totalChapters = books.reduce((n, b) => n + b.chapterCount, 0)
const featured = books.slice(0, 6)

useHead({
  title: '共创文档书库',
  meta: [
    { name: 'description', content: `${brand.name} 共创系列 ${bookCount} 本文档手册，覆盖引流、私域、销转、平台推流逻辑与 AI 落地案例，共 ${totalChapters} 个章节。` },
  ],
})
</script>

<template>
  <main id="top">
    <section class="hero hero--collage" data-enter aria-labelledby="hero-h">
      <div class="wrap">
        <div class="hero-text grid hero__grid">
          <div class="hero__text span-5">
            <h1 id="hero-h">{{ brand.name }}<br />共创文档书库</h1>
            <p class="hero__lead">{{ library.kicker }}。收录引流认知、私域打粉、销转 SOP、平台推流逻辑与 AI 落地案例的 {{ bookCount }} 本内部手册，共 {{ totalChapters }} 个章节，按书分卷阅读。</p>
            <div class="btn-row">
              <a class="btn btn--primary" href="#books">阅读书籍</a>
              <a class="btn btn--secondary" href="#about">了解{{ brand.community }}</a>
            </div>
            <p class="hero__proof">品牌名称与联系方式由全局配置统一维护。</p>
          </div>
          <div class="hero__art span-6 start-7" role="img" :aria-label="`书库界面：${bookCount} 本书与章节目录`">
            <div class="ly-piece ly-piece--main book-window" aria-hidden="true">
              <div class="book-window__bar"><span class="d-win__dots"><i></i><i></i><i></i></span><span>{{ brand.name }} · 共创书库</span></div>
              <div class="book-window__body">
                <div class="book-window__side">
                  <span class="is-on"><i></i>全部书籍</span>
                  <span><i></i>引流</span><span><i></i>私域</span><span><i></i>销转</span><span><i></i>AI 工具</span>
                </div>
                <div class="book-window__main">
                  <div class="book-window__head"><span class="book-window__title">{{ bookCount }} 本手册</span><span class="d-chip">已收录</span></div>
                  <div class="book-list">
                    <div v-for="(book, i) in featured" :key="book.id" class="book-row">
                      <span class="book-row__no">{{ String(i + 1).padStart(2, '0') }}</span>
                      <div><b>{{ book.title }}</b><small>{{ book.chapterCount }} 章 · {{ book.blockCount }} 段</small></div>
                      <span class="d-chip">阅读</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="ly-piece ly-piece--note d-card" aria-hidden="true">
              <div class="d-card__row"><span class="d-card__title">统一配置</span><span class="d-chip">全局</span></div>
              <div class="d-note__line"><i>✓</i><span>{{ brand.name }} / {{ brand.community }} 名称统一</span></div>
              <div class="d-note__line"><i>✓</i><span>联系方式集中在一个组件</span></div>
              <div class="d-note__line"><i>✓</i><span>{{ bookCount }} 本书 · {{ totalChapters }} 个章节</span></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 书库：一个统一的网格，全部手册等高卡片，挑一本开始读 -->
    <section class="section books-section" id="books" aria-labelledby="books-h">
      <div class="wrap">
        <div class="section-head">
          <h2 id="books-h">{{ bookCount }} 本手册，按书分卷。</h2>
          <p>每本独立成卷，左侧是章节目录，正文按章拆分，保留原文链接。挑一本开始读。</p>
        </div>
        <div class="grid book-grid">
          <NuxtLink v-for="book in books" :key="book.id" class="card book-card" :to="`/books/${book.slug}`">
            <span class="book-card__visual" role="img" aria-label="书籍封面示意" :data-num="String(book.id).padStart(2, '0')" aria-hidden="true">
              <span class="book-card__spine"></span>
              <span class="book-card__pages"></span>
              <span class="book-card__cover">卷 {{ String(book.id).padStart(2, '0') }}</span>
            </span>
            <span class="t-label">卷 {{ String(book.id).padStart(2, '0') }}</span>
            <h3>{{ book.title }}</h3>
            <p>{{ book.subtitle }}</p>
            <span class="book-card__meta">
              <span>{{ book.chapterCount }} 章节</span><span>{{ book.blockCount }} 段落</span>
              <span class="link">阅读 →</span>
            </span>
          </NuxtLink>
        </div>
      </div>
    </section>

    <!-- 阅读路径：软件页的 pinned-chapters 时刻 -->
    <section class="section" style="--h:2" data-moment="pinned-chapters" aria-labelledby="how-h">
      <div class="wrap mo-pc__grid">
        <div class="mo-pc__text">
          <h2 id="how-h">每本书，三步读完。</h2>
          <p class="mo-pc__lead">{{ bookCount }} 本手册按来源独立成卷，章节目录清晰可查。</p>
          <div class="btn-row"><a class="btn btn--primary" href="#books">开始阅读</a></div>
          <ol class="mo-pc__steps">
            <li class="mo-pc__step">
              <h3>分卷浏览</h3>
              <p>{{ bookCount }} 本手册按来源独立成卷，封面与章节数一眼可见，选择你需要的那本。</p>
              <figure class="mo-pc__visual"><img src="/assets/diagrams/library-shelf.svg" :alt="`${bookCount} 本书按卷排列的书架示意图`" width="1200" height="675" /></figure>
            </li>
            <li class="mo-pc__step">
              <h3>按章定位</h3>
              <p>左侧目录列出全部章节，点击即平滑定位到对应正文，长手册也不迷路。</p>
              <figure class="mo-pc__visual"><img src="/assets/diagrams/chapter-outline.svg" alt="章节目录与正文对照示意图" width="1200" height="675" /></figure>
            </li>
            <li class="mo-pc__step">
              <h3>联系共创</h3>
              <p>联系方式挂在每本书里，由全局配置统一维护，改一处即可全书生效。</p>
              <figure class="mo-pc__visual">
                <div class="contact-demo" aria-hidden="true">
                  <div class="contact-demo__head">联系方式 · 全局配置</div>
                  <div class="contact-demo__body">
                    <span class="contact-demo__avatar">{{ contact.owner.slice(0, 1) }}</span>
                    <div><strong>{{ contact.owner }}</strong><span>微信号 {{ contact.wechat }}</span></div>
                  </div>
                  <ul class="contact-demo__slogans"><li v-for="s in contact.slogans" :key="s">{{ s }}</li></ul>
                </div>
              </figure>
            </li>
          </ol>
        </div>
        <div class="mo-pc__visuals frame" aria-hidden="true"></div>
      </div>
    </section>

    <!-- 关于 + 联系方式组件（真实 HTML，数据来自全局配置） -->
    <section class="section" id="about" aria-labelledby="about-h">
      <div class="wrap">
        <div class="section-head"><h2 id="about-h">关于{{ brand.community }}</h2></div>
        <div class="grid about__grid">
          <div class="span-5 stack-5">
            <p class="lead">{{ brand.fullName }}的产品矩阵：{{ brand.tagline }}。</p>
            <p>这些文档来自共创系列的内部课程、实操手册与 AI 落地案例。站内把反复出现的品牌口径与联系方式抽成统一配置和组件，后续修改一处即可全书生效。</p>
          </div>
          <div class="span-6 start-7">
            <ContactCard />
          </div>
        </div>
        <div class="btn-row about__cta">
          <a class="btn btn--primary" href="#books">开始阅读{{ bookCount }}本手册</a>
        </div>
      </div>
    </section>
  </main>
</template>
