def build_master_playlist(renditions: list) -> str:
    lines = ["#EXTM3U"]
    for rendition in sorted(renditions, key=lambda rendition: rendition["bandwidth"]):
        lines.append(
            f'#EXT-X-STREAM-INF:BANDWIDTH={rendition["bandwidth"]},'
            f'RESOLUTION={rendition["width"]}x{rendition["height"]},'
            f'CODECS="{rendition["codecs"]}"'
        )
        lines.append(rendition["uri"])
    return "\n".join(lines) + "\n"
