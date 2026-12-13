import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fieldsFromOEmbed, parseHtmlPreview } from './boundedPreview'

describe('fieldsFromOEmbed', () => {
  it('uses the poster as title and the caption as description', () => {
    const out = fieldsFromOEmbed(
      {
        author_name: 'Juan dela Cruz',
        title: 'Juan dela Cruz on Facebook: "Hello from the post"',
        thumbnail_url: 'https://scontent.xx/a.jpg',
      },
      'https://facebook.com/share/p/abc',
      'Facebook',
    )
    assert.ok(out)
    assert.equal(out.title, 'Juan dela Cruz')
    assert.equal(out.description, 'Hello from the post')
    assert.equal(out.image, 'https://scontent.xx/a.jpg')
    assert.equal(out.siteName, 'Facebook')
  })

  it('maps TikTok oEmbed author_name to title and caption to description', () => {
    const out = fieldsFromOEmbed(
      {
        author_name: 'Kuya Chef',
        title: 'Quick garlic fried rice #cooking',
        thumbnail_url: 'https://p16-sign.tiktokcdn.com/thumb.jpg',
      },
      'https://www.tiktok.com/@kuyachef/video/123',
      'TikTok',
    )
    assert.ok(out)
    assert.equal(out.title, 'Kuya Chef')
    assert.equal(out.description, 'Quick garlic fried rice #cooking')
    assert.equal(out.siteName, 'TikTok')
  })

  it('splits Meta HTML og:title and ignores generic login walls over usable oEmbed fallback', () => {
    const splitHtml = `
      <meta property="og:site_name" content="Facebook" />
      <meta property="og:title" content='Maria Santos on Facebook: "Weekend hike views"' />
      <meta property="og:image" content="https://cdn.example/hike.jpg" />
    `
    const parsedSplit = parseHtmlPreview(splitHtml, 'https://facebook.com/share/p/xyz', 'facebook.com')
    assert.equal(parsedSplit.title, 'Maria Santos')
    assert.equal(parsedSplit.description, 'Weekend hike views')
    assert.equal(parsedSplit.image, 'https://cdn.example/hike.jpg')

    const wallHtml = `
      <title>TikTok - Make Your Day</title>
      <meta property="og:title" content="Log in or sign up to view" />
    `
    const preserved = parseHtmlPreview(wallHtml, 'https://vt.tiktok.com/abc', 'vt.tiktok.com', {
      url: 'https://vt.tiktok.com/abc',
      title: 'Kuya Chef',
      description: 'Quick garlic fried rice',
      siteName: 'TikTok',
    })
    assert.equal(preserved.title, 'Kuya Chef')
    assert.equal(preserved.description, 'Quick garlic fried rice')
  })

  it('returns null when oEmbed has no author, title, or image', () => {
    assert.equal(fieldsFromOEmbed({}, 'https://facebook.com/share/p/abc', 'Facebook'), null)
  })
})
