import json, sys

with open('/tmp/m4ilboq_api_capture.json') as f:
    caps = json.load(f)

print("captured blocks:", len(caps))

def walk(o, tweets):
    if isinstance(o, dict):
        if 'tweet_results' in o and isinstance(o['tweet_results'], dict):
            r = o['tweet_results'].get('result', {})
            if isinstance(r, dict):
                leg = r.get('legacy', {}) or (r.get('tweet', {}) or {}).get('legacy', {})
                if leg:
                    tweets.append({
                        'full_text': leg.get('full_text', ''),
                        'lang': leg.get('lang', ''),
                        'created_at': leg.get('created_at', ''),
                        'id_str': leg.get('id_str', ''),
                        'favorite_count': leg.get('favorite_count', 0),
                        'retweet_count': leg.get('retweet_count', 0),
                        'reply_count': leg.get('reply_count', 0),
                        'bookmark_count': leg.get('bookmark_count', 0),
                        'quote_count': leg.get('quote_count', 0),
                        'views': (r.get('views', {}) or {}).get('count', 0),
                    })
        for v in o.values():
            walk(v, tweets)
    elif isinstance(o, list):
        for v in o:
            walk(v, tweets)

all_tweets = []
for c in caps:
    walk(c.get('json', {}), all_tweets)

seen = {}
for t in all_tweets:
    if t['id_str'] and t['id_str'] not in seen:
        seen[t['id_str']] = t
tweets = list(seen.values())
tweets.sort(key=lambda t: t['created_at'], reverse=True)

print("=== TOTAL unique tweets from API:", len(tweets), "===\n")
for t in tweets:
    print("[%s] %s id=%s" % (t['lang'], t['created_at'], t['id_str']))
    print("  full_text: %s" % t['full_text'])
    print("  metrics: replies=%s reposts=%s likes=%s bookmarks=%s views=%s" % (
        t['reply_count'], t['retweet_count'], t['favorite_count'], t['bookmark_count'], t['views']))
    print()

with open('/tmp/m4ilboq_api_clean.json', 'w') as f:
    json.dump(tweets, f, ensure_ascii=False, indent=2)
print("saved /tmp/m4ilboq_api_clean.json")
