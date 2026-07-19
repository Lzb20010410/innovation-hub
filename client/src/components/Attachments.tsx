import { Image, Popconfirm, Button } from 'antd';
import {
  FileOutlined,
  FilePdfOutlined,
  FileWordOutlined,
  FileExcelOutlined,
  FilePptOutlined,
  FileZipOutlined,
  FileTextOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EyeOutlined,
} from '@ant-design/icons';

export interface AttachmentMeta {
  id?: number;
  stored_name: string;
  original_name: string;
  mime_type?: string;
  size?: number;
}

interface Props {
  attachments: AttachmentMeta[];
  canDelete?: boolean;
  onDelete?: (att: AttachmentMeta) => void;
}

const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

export function isImageAtt(att: AttachmentMeta): boolean {
  return (att.mime_type || '').startsWith('image/') || IMAGE_EXT.includes(extOf(att.original_name));
}

export function isPdfAtt(att: AttachmentMeta): boolean {
  return att.mime_type === 'application/pdf' || extOf(att.original_name) === '.pdf';
}

export function attUrl(att: AttachmentMeta): string {
  return `/uploads/${att.stored_name}`;
}

export function formatSize(bytes?: number): string {
  if (bytes === undefined || bytes === null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fileIcon(att: AttachmentMeta) {
  const ext = extOf(att.original_name);
  const base = { fontSize: 22 };
  if (ext === '.pdf') return <FilePdfOutlined style={{ ...base, color: '#ef4444' }} />;
  if (['.doc', '.docx'].includes(ext)) return <FileWordOutlined style={{ ...base, color: '#3b82f6' }} />;
  if (['.xls', '.xlsx'].includes(ext)) return <FileExcelOutlined style={{ ...base, color: '#10b981' }} />;
  if (['.ppt', '.pptx'].includes(ext)) return <FilePptOutlined style={{ ...base, color: '#f59e0b' }} />;
  if (ext === '.zip') return <FileZipOutlined style={{ ...base, color: '#8b5cf6' }} />;
  if (ext === '.txt') return <FileTextOutlined style={{ ...base, color: '#64748b' }} />;
  return <FileOutlined style={{ ...base, color: '#64748b' }} />;
}

export default function Attachments({ attachments, canDelete, onDelete }: Props) {
  if (!attachments || attachments.length === 0) return null;
  const images = attachments.filter(isImageAtt);
  const files = attachments.filter(a => !isImageAtt(a));

  return (
    <div className="attachments">
      {images.length > 0 && (
        <Image.PreviewGroup>
          <div className="attachment-images">
            {images.map(att => (
              <div key={att.id ?? att.stored_name} className="attachment-image-wrap">
                <Image src={attUrl(att)} alt={att.original_name} className="attachment-image" />
                {canDelete && (
                  <Popconfirm title="删除该附件？" onConfirm={() => onDelete?.(att)} okText="删除" cancelText="取消">
                    <Button size="small" danger icon={<DeleteOutlined />} className="attachment-image-del" />
                  </Popconfirm>
                )}
              </div>
            ))}
          </div>
        </Image.PreviewGroup>
      )}

      {files.length > 0 && (
        <div className="attachment-files">
          {files.map(att => (
            <div key={att.id ?? att.stored_name} className="attachment-file">
              <span className="attachment-file-icon">{fileIcon(att)}</span>
              <div className="attachment-file-info">
                <div className="attachment-file-name" title={att.original_name}>{att.original_name}</div>
                <div className="attachment-file-size">{formatSize(att.size)}</div>
              </div>
              <div className="attachment-file-actions">
                {isPdfAtt(att) && (
                  <Button type="link" size="small" icon={<EyeOutlined />} href={attUrl(att)} target="_blank">预览</Button>
                )}
                <Button type="link" size="small" icon={<DownloadOutlined />} href={attUrl(att)} download={att.original_name}>下载</Button>
                {canDelete && (
                  <Popconfirm title="删除该附件？" onConfirm={() => onDelete?.(att)} okText="删除" cancelText="取消">
                    <Button type="link" size="small" danger icon={<DeleteOutlined />}>删除</Button>
                  </Popconfirm>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
