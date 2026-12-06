import { useState } from 'react'

/**
 * Share the current recipe page via Web Share API or clipboard copy.
 * @param {{ title: string, url?: string, className?: string }} props
 */
function ShareRecipeButton({ title, url, className = 'button button--secondary' }) {
  const [message, setMessage] = useState('')

  async function handleShare() {
    setMessage('')
    const shareUrl = url || window.location.href
    const payload = {
      title: `${title} · Swap Chef`,
      text: `Check out this recipe: ${title}`,
      url: shareUrl,
    }

    try {
      if (typeof navigator.share === 'function') {
        await navigator.share(payload)
        setMessage('Shared.')
        return
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl)
        setMessage('Link copied.')
        return
      }

      window.prompt('Copy this recipe link:', shareUrl)
      setMessage('Copy the link from the prompt.')
    } catch (error) {
      if (error?.name === 'AbortError') return
      setMessage('Could not share. Copy the URL from the address bar.')
    }
  }

  return (
    <span className="share-control">
      <button type="button" className={className} onClick={handleShare}>
        Share recipe
      </button>
      {message ? (
        <span className="share-control__status muted" role="status">
          {message}
        </span>
      ) : null}
    </span>
  )
}

export default ShareRecipeButton
