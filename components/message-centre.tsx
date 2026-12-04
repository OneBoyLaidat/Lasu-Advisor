'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import { Icon } from './icons';

type InboxMessage = {
  id: string;
  sender_name: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

export function MessageCentre() {
  const [items, setItems] = useState<InboxMessage[]>([]);
  const [recipient, setRecipient] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const supabase = createClient();

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.rpc('my_messages');
      setItems((data as InboxMessage[]) || []);
    };
    load();

    const channel = supabase
      .channel('inbox')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        load
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    setBusy(true);

    try {
      const { error } = await supabase.rpc('send_message', {
        recipient: recipient.trim(),
        body,
      });
      if (error) {
        setStatus({ type: 'error', text: error.message });
      } else {
        setBody('');
        setStatus({ type: 'success', text: 'Message delivered securely.' });
        const { data } = await supabase.rpc('my_messages');
        if (data) setItems(data as InboxMessage[]);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="card panel"
      id="messages"
      aria-labelledby="messages-heading"
    >
      <div className="panel-header">
        <div className="panel-title-wrap">
          <div className="panel-icon">
            <Icon name="message" size={19} />
          </div>
          <div>
            <h2 className="panel-title" id="messages-heading">
              Secure messages
            </h2>
            <p className="panel-copy">
              Role-scoped direct messaging with real-time delivery.
            </p>
          </div>
        </div>
        <span className="badge-chip">{items.length} recent</span>
      </div>

      <form className="message-form" onSubmit={send}>
        <div className="field">
          <div className="field-header">
            <label htmlFor="msg-recipient">Recipient user ID</label>
            <span className="field-hint">Authorized UUID</span>
          </div>
          <div className="input-wrap">
            <span className="input-icon">
              <Icon name="user" size={16} />
            </span>
            <input
              id="msg-recipient"
              type="text"
              className="has-icon mono"
              required
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="UUID supplied by your authorised directory"
              spellCheck={false}
            />
          </div>
        </div>

        <div className="field">
          <div className="field-header">
            <label htmlFor="msg-body">Message</label>
            <span className="field-hint">
              {body.length.toLocaleString()} / 10,000
            </span>
          </div>
          <textarea
            id="msg-body"
            required
            maxLength={10000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write an advising note or academic inquiry…"
          />
        </div>

        <div className="card-actions">
          <button type="submit" className="primary-button" disabled={busy}>
            <Icon name="send" size={15} />
            <span>{busy ? 'Sending…' : 'Send message'}</span>
          </button>
        </div>
      </form>

      {status ? (
        <div
          className={`notice ${status.type === 'error' ? 'error' : ''}`}
          role={status.type === 'error' ? 'alert' : 'status'}
        >
          <Icon
            name={status.type === 'error' ? 'alert' : 'checkCircle'}
            size={16}
          />
          <span>{status.text}</span>
        </div>
      ) : null}

      <div className="message-feed">
        <div className="message-feed-header">
          <span>Conversation history</span>
          <span>Latest 10</span>
        </div>

        {items.length === 0 ? (
          <div className="empty-state">
            <Icon name="message" size={20} />
            <span>No messages yet. Sent and received messages appear here.</span>
          </div>
        ) : (
          items.slice(0, 10).map((item) => (
            <article className="message-item" key={item.id}>
              <div className="message-meta">
                <span className="message-sender">{item.sender_name}</span>
                <time dateTime={item.created_at}>
                  {new Date(item.created_at).toLocaleString()}
                </time>
              </div>
              <p className="message-body">{item.body}</p>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
